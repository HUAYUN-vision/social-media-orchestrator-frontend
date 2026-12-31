import { z } from 'zod';

export const messageAuthor = 'message-author';

const peer = z
  .string()
  .regex(/^-?\d+$/)
  .refine((v) => Number.isSafeInteger(Number(v)));
export const ruleSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    account: z.string().regex(/^\d+$/),
    enabled: z.boolean(),
    trigger: z.enum(['message', 'post', 'schedule', 'reminder']),
    scope: z.enum(['all', 'group', 'private', 'selected', 'people', 'groups']),
    include: z.array(peer).max(1000),
    exclude: z.array(peer).max(1000),
    keywords: z.string().max(2000),
    excludeKeywords: z.string().max(2000).optional(),
    whole: z.boolean(),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    zone: z
      .string()
      .max(100)
      .refine((v) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: v });
          return true;
        } catch {
          return false;
        }
      }),
    weekdays: z.boolean(),
    delayMinutes: z.number().int().min(1).max(525600).optional(),
    repeatMinutes: z.number().int().min(1).max(525600).optional(),
    actions: z
      .array(
        z.object({
          kind: z.enum(['reply', 'notify', 'send']),
          listMode: z.enum(['cycle', 'remove']).optional(),
          recipient: peer.refine((v) => /^[1-9]\d*$/.test(v)).optional(),
          target: z.string().max(40),
          text: z.string().trim().min(1).max(4096),
        }),
      )
      .min(1)
      .max(10),
  })
  .superRefine((rule, ctx) => {
    if (rule.trigger === 'reminder') {
      for (const field of ['delayMinutes', 'repeatMinutes'] as const) {
        if (!rule[field]) ctx.addIssue({ code: 'custom', path: [field], message: 'Enter minutes' });
      }
      if (!['private', 'selected', 'people'].includes(rule.scope))
        ctx.addIssue({ code: 'custom', path: ['scope'], message: 'Select reminder source' });
      if (rule.scope === 'selected' && rule.include.some((id) => Number(id) >= -1000000000000))
        ctx.addIssue({ code: 'custom', path: ['include'], message: 'Select channels' });
      if (rule.actions.some((a) => a.kind === 'reply'))
        ctx.addIssue({ code: 'custom', path: ['actions'], message: 'Choose a send or notification action' });
    }
    if (rule.trigger !== 'schedule' && ['selected', 'people', 'groups'].includes(rule.scope) && !rule.include.length)
      ctx.addIssue({ code: 'custom', path: ['include'], message: 'Select a conversation' });
    if (rule.scope === 'people' || rule.scope === 'groups') {
      if (rule.trigger !== 'message' && !(rule.scope === 'people' && rule.trigger === 'reminder'))
        ctx.addIssue({ code: 'custom', path: ['scope'], message: 'Invalid source' });
      if (
        rule.include.some((id) => (rule.scope === 'people' ? Number(id) <= 0 || id === rule.account : Number(id) >= 0))
      )
        ctx.addIssue({ code: 'custom', path: ['include'], message: 'Invalid conversation' });
    }
    rule.actions.forEach((action, index) => {
      if (
        action.kind === 'send' &&
        !(action.target === messageAuthor && rule.trigger !== 'schedule') &&
        !peer.safeParse(action.target).success
      )
        ctx.addIssue({ code: 'custom', path: ['actions', index, 'target'], message: 'Select a destination' });
      if (action.kind === 'reply' && rule.trigger === 'schedule')
        ctx.addIssue({ code: 'custom', path: ['actions', index, 'kind'], message: 'Choose a scheduled action' });
    });
  });
export type Rule = z.infer<typeof ruleSchema>;
export type Dialog = { id: string; name: string; photo?: string; bot?: boolean; kind: 'private' | 'group' | 'post' };
export const historyFilterSchema = z.object({
  account: ruleSchema.shape.account,
  zone: ruleSchema.shape.zone,
  trigger: ruleSchema.shape.trigger.exclude(['schedule']),
  scope: ruleSchema.shape.scope,
  include: ruleSchema.shape.include,
  exclude: ruleSchema.shape.exclude,
  keywords: ruleSchema.shape.keywords,
  excludeKeywords: ruleSchema.shape.excludeKeywords,
  whole: ruleSchema.shape.whole,
});
type Filters = Pick<Rule, 'trigger' | 'scope' | 'include' | 'exclude' | 'keywords' | 'excludeKeywords' | 'whole'>;
export function matches(r: Filters, kind: Dialog['kind'], id: string, text: string) {
  if (
    r.trigger === 'reminder' ||
    r.trigger === 'schedule' ||
    (r.trigger === 'post') !== (kind === 'post') ||
    r.exclude.includes(id)
  )
    return false;
  if ((r.scope === 'people' && kind !== 'private') || (r.scope === 'groups' && kind !== 'group')) return false;
  if (['selected', 'people', 'groups'].includes(r.scope) && !r.include.includes(id)) return false;
  if (r.trigger === 'message' && (r.scope === 'private' || r.scope === 'group') && kind !== r.scope) return false;
  return matchesKeywords(r, text);
}
export function matchesKeywords(r: Pick<Rule, 'keywords' | 'excludeKeywords' | 'whole'>, text: string) {
  const message = text.toLowerCase();
  const split = (value: string) =>
    value
      .toLowerCase()
      .split(',')
      .map((w) => w.trim())
      .filter(Boolean);
  const contains = (w: string) =>
    r.whole
      ? new RegExp('(?<![\\p{L}\\p{N}_])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}_])', 'u').test(
          message,
        )
      : message.includes(w);
  const required = split(r.keywords);
  return !split(r.excludeKeywords ?? '').some(contains) && (!required.length || required.some(contains));
}
export type HistoryResult = {
  overlapping: number;
  scanned: number;
  matched: number;
  truncated: boolean;
  examples: { id: number; date: number; text: string; values?: Record<string, string>; conflicts: string[] }[];
};

function clockFormatter(zone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });
}
export function localTime(date: Date, zone: string, formatter = clockFormatter(zone)) {
  const parts = Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    date: [parts.year, parts.month, parts.day].join('-'),
    time: parts.hour + ':' + parts.minute,
    weekend: ['Sat', 'Sun'].includes(parts.weekday ?? ''),
  };
}
export function renderText(text: string, values: Record<string, string>) {
  return text.replace(/\[([^\]]+)\]/g, (token, key: string) => (Object.hasOwn(values, key) ? values[key]! : token));
}

const formats = {
  b: 'bold',
  i: 'italic',
  u: 'underline',
  s: 'strikethrough',
  'tg-spoiler': 'spoiler',
  blockquote: 'blockquote',
  code: 'code',
} as const;
type Format = (typeof formats)[keyof typeof formats];
type Entity =
  { type: Format; offset: number; length: number } | { type: 'text_link'; offset: number; length: number; url: string };
const profileFields = new Set(['sender.username', 'chat.username']);

/** Telegram usernames are 4–32 characters. A text link stays clickable inside other formatting. */
function profileMention(value: string) {
  const name = value.trim().replace(/^@+/, '');
  if (!/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(name)) return;
  return { label: '@' + name, url: 'https://t.me/' + name };
}

function appendPlaceholders(token: string, values: Record<string, string>, text: string, entities: Entity[]) {
  const room = 4096 - text.length;
  if (room <= 0) return text;
  let chunk = '';
  const links: { offset: number; length: number; url: string }[] = [];
  const pattern = /\[([^\]]+)\]/g;
  let last = 0;
  for (let match = pattern.exec(token); match; match = pattern.exec(token)) {
    chunk += token.slice(last, match.index);
    last = match.index + match[0].length;
    const key = match[1]!;
    const known = Object.hasOwn(values, key);
    const raw = known ? values[key]! : match[0];
    const mention = known && profileFields.has(key) ? profileMention(raw) : undefined;
    if (!mention) {
      chunk += raw;
      continue;
    }
    if (chunk.endsWith('@') && !links.some((link) => link.offset + link.length === chunk.length))
      chunk = chunk.slice(0, -1);
    links.push({ offset: chunk.length, length: mention.label.length, url: mention.url });
    chunk += mention.label;
  }
  chunk += token.slice(last);
  const visible = chunk.slice(0, room);
  for (const link of links) {
    if (link.offset + link.length <= visible.length)
      entities.push({ type: 'text_link', offset: text.length + link.offset, length: link.length, url: link.url });
  }
  return text + visible;
}

export function formatMessage(template: string, values: Record<string, string>) {
  const tokens = template.split(/(<\/?(?:b|i|u|s|tg-spoiler|blockquote|code)>)/g);
  const stack: number[] = [];
  const pairs = new Map<number, number>();
  for (let i = 1; i < tokens.length; i += 2) {
    const tag = tokens[i]!;
    if (!tag.startsWith('</')) stack.push(i);
    else {
      const start = stack.at(-1);
      if (start !== undefined && tokens[start] === '<' + tag.slice(2)) {
        pairs.set(start, i);
        pairs.set(i, start);
        stack.pop();
      }
    }
  }
  let text = '';
  const offsets = new Map<number, number>();
  const entities: Entity[] = [];
  tokens.forEach((token, i) => {
    const partner = pairs.get(i);
    if (partner === undefined) text = appendPlaceholders(token, values, text, entities);
    else if (partner > i) offsets.set(i, text.length);
    else {
      const offset = offsets.get(partner)!;
      const length = text.length - offset;
      const tag = tokens[partner]!.slice(1, -1) as keyof typeof formats;
      if (length) entities.push({ type: formats[tag], offset, length });
    }
  });
  entities.reverse().sort((a, b) => a.offset - b.offset || b.length - a.length);
  return { text, entities };
}

export function nextScheduledTime(after: Date, time: string, zone: string, weekdays: boolean) {
  const formatter = clockFormatter(zone);
  const start = Math.floor(after.getTime() / 60000) * 60000;
  for (let minute = 1; minute <= 5 * 24 * 60; minute++) {
    const local = localTime(new Date(start + minute * 60000), zone, formatter);
    if (local.time === time && !(weekdays && local.weekend)) return local;
  }
}
