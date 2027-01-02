import { openAsBlob } from 'node:fs';

import { Api, type TelegramClient, utils } from 'teleproto';
import { NewMessage, type NewMessageEvent } from 'teleproto/events/NewMessage';

import { db } from '@/auth/server/database';

import { initLists, publishFromLists } from './content-lists';
import { maintainMedia } from './list-media';
import { messageAuthor, localTime, matches, formatMessage, type Rule } from './model';
import { attachReminders } from './reminders';

let initialized: ReturnType<typeof db> | undefined;
export function store() {
  const conn = db();
  if (initialized === conn) return conn;
  conn.exec(`CREATE TABLE IF NOT EXISTS automations(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,account TEXT NOT NULL,body TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS automation_owner ON automations(owner,account);
 CREATE TABLE IF NOT EXISTS automation_runs(rule TEXT REFERENCES automations(id) ON DELETE CASCADE,event TEXT,action INTEGER,status TEXT,created INTEGER, PRIMARY KEY(rule,event,action));
 CREATE TABLE IF NOT EXISTS reminder_waits(rule TEXT NOT NULL REFERENCES automations(id) ON DELETE CASCADE,chat TEXT NOT NULL,slot INTEGER NOT NULL,message INTEGER NOT NULL,root INTEGER NOT NULL,due INTEGER NOT NULL,PRIMARY KEY(rule,chat,slot));
 CREATE INDEX IF NOT EXISTS reminder_due ON reminder_waits(rule,due);
 CREATE TRIGGER IF NOT EXISTS reset_reminders AFTER UPDATE OF body ON automations WHEN OLD.body <> NEW.body BEGIN DELETE FROM reminder_waits WHERE rule=NEW.id; END;`);
  initLists(conn);
  initialized = conn;
  maintainMedia(conn);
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
export function messageValues(
  message: Api.Message,
  id: string,
  chat: Awaited<ReturnType<Api.Message['getChat']>>,
  sender: Awaited<ReturnType<Api.Message['getSender']>>,
) {
  return {
    'chat.title': chat ? utils.getDisplayName(chat) : id,
    'sender.id': message.senderId?.toString() || '',
    'sender.username': sender && 'username' in sender ? sender.username || '' : '',
    'sender.first_name': sender && 'firstName' in sender ? sender.firstName || '' : '',
    'sender.last_name': sender && 'lastName' in sender ? sender.lastName || '' : '',
    'chat.id': id,
    'chat.username': chat && 'username' in chat ? chat.username || '' : '',
    'message.id': String(message.id),
    'sender.name': sender ? utils.getDisplayName(sender) : message.senderId?.toString() || id,
    'message.text': message.message || '',
    'message.link': id.startsWith('-100') ? 'https://t.me/c/' + id.slice(4) + '/' + message.id : '',
  };
}
export function attachAutomations(owner: string, account: string, client: TelegramClient, current: () => boolean) {
  async function run(
    rule: Rule & { id: string },
    event: string,
    values: Record<string, string>,
    source?: Api.Message,
    eventMessage?: NewMessageEvent,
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
        await publishFromLists(conn, owner, action.text, action.listMode === 'remove', async (listValues, file) => {
          const { text, entities } = formatMessage(action.text, { ...values, ...listValues });
          if (file && text.length > 1024) throw Error('Caption too long');
          const types = {
            bold: Api.MessageEntityBold,
            italic: Api.MessageEntityItalic,
            underline: Api.MessageEntityUnderline,
            strikethrough: Api.MessageEntityStrike,
            spoiler: Api.MessageEntitySpoiler,
            blockquote: Api.MessageEntityBlockquote,
            code: Api.MessageEntityCode,
          };
          const formattingEntities = entities.map((entity) =>
            entity.type === 'text_link'
              ? new Api.MessageEntityTextUrl({ offset: entity.offset, length: entity.length, url: entity.url })
              : new types[entity.type]({ offset: entity.offset, length: entity.length }),
          );
          const message = {
            message: text,
            ...(file && { file }),
            parseMode: false as const,
            ...(formattingEntities.length && { formattingEntities }),
          };
          if (action.kind === 'reply') await eventMessage!.reply(message);
          else if (action.kind === 'send' && action.target === messageAuthor) {
            const peer = await source?.getInputSender();
            if (!(peer instanceof Api.InputPeerUser || peer instanceof Api.InputPeerUserFromMessage))
              throw Error('Message author unavailable');
            await client.sendMessage(peer, message);
          } else if (action.kind === 'send')
            await client.sendMessage(await resolveDestination(client, action.target), message);
          else {
            const token = process.env.TELEGRAM_BOT_TOKEN;
            if (!token) throw Error();
            let form: FormData | undefined;
            if (file) {
              form = new FormData();
              form.set('chat_id', action.recipient || account);
              form.set(
                'document',
                Buffer.isBuffer(file) ? new Blob([new Uint8Array(file)]) : await openAsBlob(file.path),
                file.name,
              );
              form.set('caption', text);
              form.set('caption_entities', JSON.stringify(entities));
            }
            const response = await fetch(
              'https://api.telegram.org/bot' + token + (file ? '/sendDocument' : '/sendMessage'),
              {
                method: 'POST',
                headers: form ? undefined : { 'Content-Type': 'application/json' },
                body:
                  form ??
                  JSON.stringify({
                    chat_id: action.recipient || account,
                    text,
                    ...(entities.length && {
                      entities: entities.map((entity) =>
                        entity.type === 'text_link'
                          ? { type: entity.type, offset: entity.offset, length: entity.length, url: entity.url }
                          : { type: entity.type, offset: entity.offset, length: entity.length },
                      ),
                    }),
                  }),
                signal: AbortSignal.timeout(file ? 600000 : 15000),
              },
            );
            if (!response.ok) throw Error();
          }
        });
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
            ...messageValues(e.message, id, chat, sender),
          },
          e.message,
          e,
        );
    },
    new NewMessage({ incoming: true }),
  );
  const checkReminders = attachReminders(
    client,
    owner,
    account,
    current,
    store(),
    () => rules(owner, account),
    (id) => resolveDestination(client, id),
    run,
  );
  const timer = setInterval(async () => {
    if (!current()) {
      clearInterval(timer);
      return;
    }
    if (!client.connected) return;
    void checkReminders();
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
