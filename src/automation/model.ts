import { z } from 'zod';

const peer = z
  .string()
  .regex(/^-?\d+$/)
  .refine((v) => Number.isSafeInteger(Number(v)));
export const ruleSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    account: z.string().regex(/^\d+$/),
    enabled: z.boolean(),
    trigger: z.enum(['message', 'post', 'schedule']),
    scope: z.enum(['all', 'group', 'private', 'selected']),
    include: z.array(peer).max(1000),
    exclude: z.array(peer).max(1000),
    keywords: z.string().max(2000),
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
    actions: z
      .array(
        z.object({
          kind: z.enum(['reply', 'notify', 'send']),
          recipient: peer.refine((v) => /^[1-9]\d*$/.test(v)).optional(),
          target: z.string().max(40),
          text: z.string().trim().min(1).max(4096),
        }),
      )
      .min(1)
      .max(10),
  })
  .superRefine((rule, ctx) => {
    if (rule.trigger !== 'schedule' && rule.scope === 'selected' && !rule.include.length)
      ctx.addIssue({ code: 'custom', path: ['include'], message: 'Select a conversation' });
    rule.actions.forEach((action, index) => {
      if (action.kind === 'send' && !peer.safeParse(action.target).success)
        ctx.addIssue({ code: 'custom', path: ['actions', index, 'target'], message: 'Select a destination' });
      if (action.kind === 'reply' && rule.trigger === 'schedule')
        ctx.addIssue({ code: 'custom', path: ['actions', index, 'kind'], message: 'Choose a scheduled action' });
    });
  });
export type Rule = z.infer<typeof ruleSchema>;
export type Dialog = { id: string; name: string; photo?: string; bot?: boolean; kind: 'private' | 'group' | 'post' };
export function matches(r: Rule, kind: Dialog['kind'], id: string, text: string) {
  if (r.trigger === 'schedule' || (r.trigger === 'post') !== (kind === 'post') || r.exclude.includes(id)) return false;
  if (r.scope === 'selected' && !r.include.includes(id)) return false;
  if (r.trigger === 'message' && (r.scope === 'private' || r.scope === 'group') && kind !== r.scope) return false;
  const words = r.keywords
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const message = text.toLowerCase();
  return (
    !words.length ||
    words.some((w) =>
      r.whole
        ? new RegExp(
            '(?<![\\p{L}\\p{N}_])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}_])',
            'u',
          ).test(message)
        : message.includes(w),
    )
  );
}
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

export function nextScheduledTime(after: Date, time: string, zone: string, weekdays: boolean) {
  const formatter = clockFormatter(zone);
  const start = Math.floor(after.getTime() / 60000) * 60000;
  for (let minute = 1; minute <= 5 * 24 * 60; minute++) {
    const local = localTime(new Date(start + minute * 60000), zone, formatter);
    if (local.time === time && !(weekdays && local.weekend)) return local;
  }
}
