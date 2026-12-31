import { randomUUID } from 'node:crypto';

import type { NextRequest } from 'next/server';
import { Api, type TelegramClient } from 'teleproto';
import { z } from 'zod';

import { requireActionCode } from '@/auth/server/action-code';
import { authenticated, failure, json } from '@/auth/server/http';
import { connectedAccount, status } from '@/auth/server/social';
import { listNames } from '@/automation/content-lists';
import { inspectHistory } from '@/automation/history';
import { historyFilterSchema, ruleSchema } from '@/automation/model';
import { rules, store } from '@/automation/runtime';
import { readJson } from '@/shared/lib/read-json.server';

async function validRecipients(client: TelegramClient, account: string, recipients: Set<string>) {
  recipients.delete(account);
  if (!recipients.size) return true;
  for await (const d of client.iterDialogs({})) {
    if (d.entity instanceof Api.User && !d.entity.bot && !d.entity.deleted) recipients.delete(d.entity.id.toString());
    if (!recipients.size) return true;
  }
  return false;
}

async function recipientStatus(recipient: string) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { status: 'unconfigured' };
  const api = 'https://api.telegram.org/bot' + token + '/';
  try {
    const response = await fetch(api + 'sendChatAction', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: recipient, action: 'typing' }),
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) return { status: 'ready' };
    const error = await response.json();
    if (response.status !== 403 && !/chat not found/i.test(error.description || '')) return { status: 'unknown' };
    const me = await fetch(api + 'getMe', { signal: AbortSignal.timeout(8000) })
      .then((r) => r.json())
      .catch(() => null);
    return { status: 'unavailable', username: me?.result?.username };
  } catch {
    return { status: 'unknown' };
  }
}

export async function GET(req: NextRequest) {
  const auth = authenticated(req);
  if (!auth) return failure('unauthorized');
  const account = req.nextUrl.searchParams.get('account');
  if (account) {
    const client = connectedAccount(auth.id, account);
    if (!client) return json({ error: 'offline' }, 503);
    const photo = req.nextUrl.searchParams.get('photo');
    if (photo) {
      if (!/^-?\d+$/.test(photo) || !Number.isSafeInteger(Number(photo))) return failure('invalid');
      const bytes = await client.downloadProfilePhoto(Number(photo), { isBig: false }).catch(() => undefined);
      if (!Buffer.isBuffer(bytes) || !bytes.length) return new Response(null, { status: 404 });
      return new Response(new Uint8Array(bytes), {
        headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=300' },
      });
    }
    const dialogs = [];
    for await (const d of client.iterDialogs({})) {
      if (d.id)
        dialogs.push({
          id: d.id.toString(),
          name: d.title || d.id.toString(),
          photo:
            d.entity && 'photo' in d.entity && d.entity.photo && 'photoId' in d.entity.photo
              ? '/auth/automations?' +
                new URLSearchParams({ account, photo: d.id.toString(), v: d.entity.photo.photoId.toString() })
              : undefined,
          bot: d.entity instanceof Api.User && !!(d.entity.bot || d.entity.deleted),
          kind: d.isGroup ? 'group' : d.isUser ? 'private' : 'post',
        });
    }
    return json({ dialogs });
  }
  const accounts = status(auth.id, auth.session).accounts;
  const history = store()
    .prepare(
      'SELECT r.action,r.status,r.created,a.id FROM automation_runs r JOIN automations a ON a.id=r.rule WHERE a.owner=? ORDER BY r.created DESC LIMIT 20',
    )
    .all(auth.id);
  return json({ rules: rules(auth.id), accounts, history, lists: listNames(store(), auth.id) });
}
const command = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('history'),
    owner: z.string(),
    id: z.uuid().optional(),
    rule: historyFilterSchema,
    source: z
      .string()
      .regex(/^-?\d+$/)
      .refine((v) => Number.isSafeInteger(Number(v))),
    start: z.number().int().nonnegative(),
    end: z.number().int().positive(),
  }),
  z.object({ op: z.literal('save'), owner: z.string(), id: z.uuid().optional(), rule: ruleSchema }),
  z.object({
    op: z.literal('recipientStatus'),
    account: z.string().regex(/^\d+$/),
    recipient: z.string().regex(/^\d+$/),
  }),
  z.object({ op: z.literal('pause'), owner: z.string(), id: z.uuid() }),
  z.object({ op: z.literal('delete'), owner: z.string(), id: z.uuid() }),
]);
export async function POST(req: NextRequest) {
  const auth = authenticated(req);
  if (!auth) return failure('unauthorized');
  const parsed = command.safeParse(await readJson(req, 512 * 1024));
  if (!parsed.success) {
    const issue = parsed.error.issues.find((i) => i.path[0] === 'rule');
    return issue ? json({ field: issue.path.slice(1).join('.') }, 422) : failure('invalid');
  }
  const cmd = parsed.data;
  if (cmd.op === 'recipientStatus') {
    const { account, recipient } = cmd;
    const client = connectedAccount(auth.id, account);
    if (!client || !(await validRecipients(client, account, new Set([recipient])))) return failure('invalid');
    return json(await recipientStatus(recipient));
  }
  if (cmd.owner !== auth.id) return failure('invalid');
  if (cmd.op === 'history') {
    if (cmd.end <= cmd.start || cmd.end - cmd.start > 8 * 86400 || cmd.end > Math.floor(Date.now() / 1000) + 60)
      return failure('invalid');
    const client = connectedAccount(auth.id, cmd.rule.account);
    if (!client) return json({ error: 'offline' }, 503);
    try {
      return json(
        await inspectHistory(
          client,
          cmd.rule,
          cmd.source,
          cmd.start,
          cmd.end,
          rules(auth.id, cmd.rule.account).filter((r) => r.id !== cmd.id),
          req.signal,
        ),
      );
    } catch {
      return json({ error: 'history_unavailable' }, 502);
    }
  }
  const point = cmd.op === 'delete' ? 'deleteRule' : cmd.op === 'save' && !cmd.id ? 'createRule' : 'editRule';
  const denied = requireActionCode(req, auth.id, point);
  if (denied) return denied;
  const conn = store();
  if (cmd.op === 'pause') {
    conn
      .prepare("UPDATE automations SET body=json_set(body,'$.enabled',json('false')) WHERE id=? AND owner=?")
      .run(cmd.id, auth.id);
    return json({ ok: true });
  }
  if (cmd.op === 'delete') {
    conn.prepare('DELETE FROM automations WHERE id=? AND owner=?').run(cmd.id, auth.id);
    return json({ ok: true });
  }
  if (!status(auth.id, auth.session).accounts.some((a) => a.telegramId === cmd.rule.account))
    return json({ field: 'account' }, 422);
  const verified = new Set<string>();
  for (const [index, action] of cmd.rule.actions.entries()) {
    if (action.kind !== 'notify') continue;
    const recipient = action.recipient || cmd.rule.account;
    if (verified.has(recipient)) continue;
    const field = `actions.${index}.recipient`;
    const client = connectedAccount(auth.id, cmd.rule.account);
    if (!client) return json({ field: 'account' }, 422);
    const allowed = await validRecipients(client, cmd.rule.account, new Set([recipient])).catch(() => false);
    if (!allowed) return json({ field, status: 'unknown' }, 422);
    const result = await recipientStatus(recipient);
    if (result.status !== 'ready') return json({ field, ...result }, 422);
    verified.add(recipient);
  }
  const body = JSON.stringify(cmd.rule);
  if (cmd.id) {
    if (
      !conn
        .prepare('UPDATE automations SET body=?,account=? WHERE id=? AND owner=?')
        .run(body, cmd.rule.account, cmd.id, auth.id).changes
    )
      return failure('invalid');
  } else conn.prepare('INSERT INTO automations VALUES(?,?,?,?)').run(randomUUID(), auth.id, cmd.rule.account, body);
  return json({ ok: true });
}
