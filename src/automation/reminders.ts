import { Api, type TelegramClient, utils } from 'teleproto';
import { NewMessage, type NewMessageEvent } from 'teleproto/events/NewMessage';
import { Raw } from 'teleproto/events/Raw';

import type { db } from '@/auth/server/database';

import { localTime, matchesKeywords, type Rule } from './model';

type SavedRule = Rule & { id: string };

export function commentRoot(message: Api.Message) {
  const header = message.replyTo;
  return header instanceof Api.MessageReplyHeader && !header.replyToPeerId
    ? header.replyToTopId || header.replyToMsgId || 0
    : 0;
}
export function discussionChannel(post?: Api.Message) {
  return post?.fromId instanceof Api.PeerChannel && post.fwdFrom ? utils.getPeerId(post.fromId) : undefined;
}

export function attachReminders(
  client: TelegramClient,
  owner: string,
  account: string,
  current: () => boolean,
  conn: ReturnType<typeof db>,
  getRules: () => SavedRule[],
  resolvePeer: (id: string) => ReturnType<TelegramClient['getInputEntity']>,
  notify: (rule: SavedRule, event: string, values: Record<string, string>, source: Api.Message) => Promise<void>,
) {
  const enqueue = conn.prepare(`
    INSERT INTO reminder_waits(rule, chat, slot, message, root, due)
    SELECT id, ?, ?, ?, ?, ? FROM automations WHERE id=? AND body=?
    ON CONFLICT(rule,chat,slot) DO UPDATE SET message=excluded.message, due=excluded.due
    WHERE excluded.message > reminder_waits.message`);
  client.addEventHandler(
    async (event: NewMessageEvent) => {
      const chat = event.chatId?.toString();
      if (!current() || !chat || chat === account || chat === process.env.TELEGRAM_BOT_TOKEN?.split(':')[0]) return;
      const message = event.message;
      const candidates = getRules().filter(
        (r) =>
          r.enabled &&
          r.trigger === 'reminder' &&
          matchesKeywords(r, message.message || '') &&
          (r.scope === 'people'
            ? event.isPrivate && r.include.includes(chat)
            : r.scope === 'private'
              ? event.isPrivate
              : message.peerId instanceof Api.PeerChannel && !message.post),
      );
      if (!candidates.length) return;
      let channel: string | undefined;
      let root = 0;
      if (event.isPrivate) {
        const sender = await message.getSender();
        if (sender instanceof Api.User && (sender.bot || sender.deleted)) return;
      } else {
        root = commentRoot(message);
        if (!root) return;
        const [post] = await client.getMessages(message.peerId, { ids: [root] });
        channel = discussionChannel(post);
        if (!channel) return;
      }
      if (!current()) return;
      for (const { id, ...rule } of candidates) {
        if (channel && !rule.include.includes(channel)) continue;
        enqueue.run(
          chat,
          root ? message.id : 0,
          message.id,
          root,
          message.date * 1000 + rule.delayMinutes! * 60000,
          id,
          JSON.stringify(rule),
        );
      }
    },
    new NewMessage({ incoming: true }),
  );

  const acknowledge = conn.prepare(`
    DELETE FROM reminder_waits WHERE chat=? AND
    ((slot=0 AND message<=?) OR message=?) AND
    rule IN (SELECT id FROM automations WHERE owner=? AND account=?)`);
  client.addEventHandler(
    (event: NewMessageEvent) => {
      if (!current() || !event.chatId) return;
      acknowledge.run(
        event.chatId.toString(),
        event.isPrivate ? event.message.id : 0,
        event.isPrivate ? 0 : (event.message.replyToMsgId ?? 0),
        owner,
        account,
      );
    },
    new NewMessage({ outgoing: true }),
  );
  client.addEventHandler(
    (update: Api.UpdateMessageReactions) => {
      if (current() && update.reactions.results.some((r) => r.chosenOrder != null))
        acknowledge.run(utils.getPeerId(update.peer), 0, update.msgId, owner, account);
    },
    new Raw({ types: [Api.UpdateMessageReactions] }),
  );

  const due = conn.prepare(
    'SELECT chat, slot, message, root, due FROM reminder_waits WHERE rule=? AND due<=? ORDER BY due LIMIT 50',
  );
  const remove = conn.prepare('DELETE FROM reminder_waits WHERE rule=? AND chat=? AND slot=? AND message=? AND due=?');
  const advance = conn.prepare(
    'UPDATE reminder_waits SET due=? WHERE rule=? AND chat=? AND slot=? AND message=? AND due=?',
  );
  let checking = false;
  return async function check() {
    if (checking) return;
    checking = true;
    try {
      for (const rule of getRules().filter((r) => r.enabled && r.trigger === 'reminder')) {
        for (const row of due.all(rule.id, Date.now())) {
          if (!current()) return;
          const chat = String(row.chat),
            root = Number(row.root),
            id = Number(row.message);
          const key = [rule.id, chat, Number(row.slot), id, Number(row.due)];
          if (rule.scope === 'people' && !rule.include.includes(chat)) {
            remove.run(...key);
            continue;
          }
          try {
            const peer = await resolvePeer(chat);
            const [message] = await client.getMessages(peer, root ? { ids: [id] } : { limit: 1 });
            let reactions = message?.reactions;
            if (message?.id === id && reactions?.min) {
              const result = await client.invoke(new Api.messages.GetMessagesReactions({ peer, id: [id] }));
              const update =
                'updates' in result &&
                result.updates.find(
                  (item): item is Api.UpdateMessageReactions =>
                    item instanceof Api.UpdateMessageReactions &&
                    item.msgId === id &&
                    utils.getPeerId(item.peer) === chat,
                );
              if (!update || update.reactions.min) throw Error('Reaction status unavailable');
              reactions = update.reactions;
            }
            let handled =
              !message ||
              message.id !== id ||
              !matchesKeywords(rule, message.message || '') ||
              message.out ||
              reactions?.results.some((r) => r.chosenOrder != null);
            if (!handled && root) {
              for await (const reply of client.iterMessages(peer, { replyTo: root, minId: id })) {
                if (reply.id <= id) break;
                if (reply.out && reply.replyToMsgId === id) {
                  handled = true;
                  break;
                }
              }
            }
            if (!current()) return;
            if (handled || !message) {
              remove.run(...key);
              continue;
            }
            const [entity, sender] = await Promise.all([message.getChat(), message.getSender()]);
            const time = localTime(new Date(), rule.zone);
            const username = sender && 'username' in sender ? sender.username || '' : '';
            const values = {
              'chat.id': chat,
              'chat.title': entity ? utils.getDisplayName(entity) : chat,
              'chat.username': entity && 'username' in entity ? entity.username || '' : '',
              'sender.id': message.senderId?.toString() || '',
              'sender.name': sender ? utils.getDisplayName(sender) : chat,
              'sender.username': username,
              'sender.first_name': sender && 'firstName' in sender ? sender.firstName || '' : '',
              'sender.last_name': sender && 'lastName' in sender ? sender.lastName || '' : '',
              'message.text': message.message || '',
              'message.id': String(id),
              'message.link': root
                ? 'https://t.me/c/' + (-Number(chat) - 1000000000000) + '/' + id
                : username
                  ? 'https://t.me/' + username
                  : 'tg://user?id=' + chat,
              'date()': time.date,
              'now()': time.time,
            };
            if (current() && advance.run(Date.now() + rule.repeatMinutes! * 60000, ...key).changes)
              await notify(rule, 'reminder:' + chat + ':' + id + ':' + row.due, values, message);
          } catch {
            // Telegram may be temporarily offline. Recheck before attempting delivery.
            advance.run(Date.now() + 60000, ...key);
          }
        }
      }
    } finally {
      checking = false;
    }
  };
}
