import { randomUUID } from 'node:crypto';

import type { NextRequest } from 'next/server';
import { z } from 'zod';

import { authenticated, failure, json } from '@/auth/server/http';
import { connectedAccount, status } from '@/auth/server/social';
import { ruleSchema } from '@/automation/model';
import { rules, store } from '@/automation/runtime';

export async function GET(req: NextRequest) {
  const auth = authenticated(req);
  if (!auth) return failure('unauthorized');
  const account = req.nextUrl.searchParams.get('account');
  if (account) {
    const client = connectedAccount(auth.id, account);
    if (!client) return json({ error: 'offline' }, 503);
    const dialogs = [];
    for await (const d of client.iterDialogs({})) {
      if (d.id)
        dialogs.push({
          id: d.id.toString(),
          name: d.title || d.id.toString(),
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
  return json({ rules: rules(auth.id), accounts, history });
}
const command = z.discriminatedUnion('op', [
  z.object({ op: z.literal('save'), owner: z.string(), id: z.uuid().optional(), rule: ruleSchema }),
  z.object({ op: z.literal('delete'), owner: z.string(), id: z.uuid() }),
]);
export async function POST(req: NextRequest) {
  const auth = authenticated(req);
  if (!auth) return failure('unauthorized');
  const parsed = command.safeParse(await req.json().catch(() => null));
  if (!parsed.success || parsed.data.owner !== auth.id) return failure('invalid');
  const cmd = parsed.data,
    conn = store();
  if (cmd.op === 'delete') {
    conn.prepare('DELETE FROM automations WHERE id=? AND owner=?').run(cmd.id, auth.id);
    return json({ ok: true });
  }
  if (!status(auth.id, auth.session).accounts.some((a) => a.telegramId === cmd.rule.account)) return failure('invalid');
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
