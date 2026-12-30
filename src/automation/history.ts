import { Api, type TelegramClient } from 'teleproto';
import type { z } from 'zod';

import { localTime, type HistoryResult, type historyFilterSchema, matches, matchesKeywords, type Rule } from './model';
import { commentRoot, discussionChannel } from './reminders';
import { messageValues } from './runtime';

type Filter = z.infer<typeof historyFilterSchema>;
const scanLimit = 1000;

export async function inspectHistory(
  client: TelegramClient,
  rule: Filter,
  source: string,
  start: number,
  end: number,
  others: (Rule & { id: string })[],
  signal: AbortSignal,
): Promise<HistoryResult> {
  const result: HistoryResult = { overlapping: 0, scanned: 0, matched: 0, truncated: false, examples: [] };
  const dialog = await client.getEntity(Number(source));
  const privateChat = dialog instanceof Api.User;
  const comments = rule.trigger === 'reminder' && rule.scope === 'selected';
  if (source === process.env.TELEGRAM_BOT_TOKEN?.split(':')[0]) return result;
  let peer = await client.getInputEntity(dialog);
  if (comments) {
    if (!(dialog instanceof Api.Channel) || !dialog.broadcast || !rule.include.includes(source)) return result;
    const full = await client.invoke(new Api.channels.GetFullChannel({ channel: dialog }));
    const linked = full.fullChat instanceof Api.ChannelFull && full.fullChat.linkedChatId;
    if (!linked) return result;
    const group = full.chats.find((chat) => chat instanceof Api.Channel && chat.id.equals(linked));
    peer = await client.getInputEntity(group || new Api.PeerChannel({ channelId: linked }));
  } else if (
    rule.trigger === 'reminder' &&
    ((rule.scope === 'people' && !rule.include.includes(source)) ||
      !privateChat ||
      dialog.bot ||
      dialog.deleted ||
      source === rule.account)
  )
    return result;

  const candidates: Api.Message[] = [];
  for await (const message of client.iterMessages(peer, { offsetDate: end, limit: scanLimit + 1 })) {
    signal.throwIfAborted();
    if (message.date < start) break;
    if (message.date >= end) continue;
    if (result.scanned === scanLimit) {
      result.truncated = true;
      break;
    }
    result.scanned++;
    if (message.out || message.action || !(message instanceof Api.Message)) continue;
    const kind = message.post ? 'post' : privateChat ? 'private' : 'group';
    const text = message.message || '';
    if (
      rule.trigger === 'reminder'
        ? matchesKeywords(rule, text) && (!comments || commentRoot(message))
        : matches(rule, kind, source, text)
    )
      candidates.push(message);
  }

  const roots = new Set<number>();
  if (comments) {
    const ids = [...new Set(candidates.map(commentRoot))];
    for (let i = 0; i < ids.length; i += 100) {
      signal.throwIfAborted();
      for (const post of await client.getMessages(peer, { ids: ids.slice(i, i + 100) }))
        if (post && discussionChannel(post) === source) roots.add(post.id);
    }
  }
  for (const message of candidates) {
    if (comments && !roots.has(commentRoot(message))) continue;
    result.matched++;

    const kind = message.post ? 'post' : privateChat ? 'private' : 'group';
    const text = message.message || '';
    const conflicts =
      rule.trigger === 'reminder'
        ? []
        : others.filter((other) => other.enabled && matches(other, kind, source, text)).map((other) => other.name);
    if (conflicts.length) result.overlapping++;
    if (result.examples.length >= 50) continue;
    signal.throwIfAborted();
    const clock = localTime(new Date(message.date * 1000), rule.zone);
    const values =
      rule.trigger === 'reminder'
        ? undefined
        : {
            ...messageValues(message, source, dialog, await message.getSender().catch(() => undefined)),
            'date()': clock.date,
            'now()': clock.time,
          };
    result.examples.push({
      id: message.id,
      date: message.date,
      text: text.length > 512 ? text.slice(0, 511) + '…' : text,
      conflicts,
      values,
    });
  }
  return result;
}
