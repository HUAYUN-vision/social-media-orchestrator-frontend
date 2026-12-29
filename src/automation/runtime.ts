import { type TelegramClient, utils } from 'teleproto';
import { NewMessage, type NewMessageEvent } from 'teleproto/events/NewMessage';

import { db } from '@/auth/server/database';

import { localTime, matches, renderText, type Rule } from './model';

let initialized: ReturnType<typeof db> | undefined;
export function store() {
  const conn = db();
  if (initialized === conn) return conn;
  conn.exec(`CREATE TABLE IF NOT EXISTS automations(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,account TEXT NOT NULL,body TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS automation_owner ON automations(owner,account);
 CREATE TABLE IF NOT EXISTS automation_runs(rule TEXT REFERENCES automations(id) ON DELETE CASCADE,event TEXT,action INTEGER,status TEXT,created INTEGER, PRIMARY KEY(rule,event,action));`);
  initialized = conn;
  return conn;
}
export function rules(owner: string, account?: string) {
  const sql = 'SELECT id,body FROM automations WHERE owner=?';
  return (
    account
      ? store()
          .prepare(sql + ' AND account=?')
          .all(owner, account)
      : store().prepare(sql).all(owner)
  ).map((row) => ({ id: String(row.id), ...(JSON.parse(String(row.body)) as Rule) }));
}
async function resolveDestination(client: TelegramClient, target: string) {
  // A restored StringSession starts with an empty in-memory peer cache.
  try {
    return await client.getInputEntity(Number(target));
  } catch {
    for await (const dialog of client.iterDialogs({})) {
      if (dialog.id?.toString() === target && dialog.inputEntity) return dialog.inputEntity;
    }
    throw Error('Destination unavailable');
  }
}
export function attachAutomations(owner: string, account: string, client: TelegramClient, current: () => boolean) {
  async function run(
    rule: Rule & { id: string },
    event: string,
    values: Record<string, string>,
    msg?: NewMessageEvent,
  ) {
    const conn = store();
    const { id, ...config } = rule;
    const claim = conn.prepare(
      "INSERT OR IGNORE INTO automation_runs SELECT id, ?, ?, 'pending', ? FROM automations WHERE id=? AND owner=? AND body=?",
    );
    for (const [index, action] of rule.actions.entries()) {
      if (!current()) return;
      const claimed = claim.run(event, index, Date.now(), id, owner, JSON.stringify(config));
      if (!claimed.changes) return;
      let success = false;
      try {
        const text = renderText(action.text, values).slice(0, 4096);
        if (action.kind === 'reply') await msg!.reply({ message: text, parseMode: false });
        else if (action.kind === 'send')
          await client.sendMessage(await resolveDestination(client, action.target), {
            message: text,
            parseMode: false,
          });
        else {
          const token = process.env.TELEGRAM_BOT_TOKEN;
          if (!token) throw Error();
          const response = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: action.recipient || account, text }),
            signal: AbortSignal.timeout(15000),
          });
          if (!response.ok) throw Error();
        }
        success = true;
      } catch {
        success = false;
      } finally {
        conn
          .prepare('UPDATE automation_runs SET status=? WHERE rule=? AND event=? AND action=?')
          .run(success ? 'ok' : 'error', rule.id, event, index);
      }
    }
  }
  const clock = (r: Rule, date: Date) => {
    const t = localTime(date, r.zone);
    return { 'now()': t.time, 'date()': t.date };
  };
  client.addEventHandler(
    async (e: NewMessageEvent) => {
      if (
        !current() ||
        e.message.out ||
        !e.chatId ||
        e.chatId.toString() === process.env.TELEGRAM_BOT_TOKEN?.split(':')[0]
      )
        return;
      const id = e.chatId.toString(),
        text = e.message.message || '';
      const kind = e.message.post ? 'post' : e.isPrivate ? 'private' : 'group';
      const matching = rules(owner, account).filter((r) => r.enabled && matches(r, kind, id, text));
      if (!matching.length) return;
      const [chat, sender] = await Promise.all([
        e.getChat().catch(() => undefined),
        e.message.getSender().catch(() => undefined),
      ]);
      for (const r of matching)
        await run(
          r,
          id + ':' + e.message.id,
          {
            ...clock(r, new Date(e.message.date * 1000)),
            'chat.title': chat ? utils.getDisplayName(chat) : id,
            'sender.name': sender ? utils.getDisplayName(sender) : e.message.senderId?.toString() || id,
            'message.text': text,
            'message.link': id.startsWith('-100') ? 'https://t.me/c/' + id.slice(4) + '/' + e.message.id : '',
          },
          e,
        );
    },
    new NewMessage({ incoming: true }),
  );
  const timer = setInterval(async () => {
    if (!current()) {
      clearInterval(timer);
      return;
    }
    if (!client.connected) return;
    const now = new Date();
    for (const r of rules(owner, account)) {
      if (!r.enabled || r.trigger !== 'schedule') continue;
      const t = localTime(now, r.zone);
      if (r.time === t.time && !(r.weekdays && t.weekend))
        await run(r, 'schedule:' + t.date + ':' + t.time, clock(r, now));
    }
  }, 10000);
  timer.unref();
}
