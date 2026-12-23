// В query и в значениях вроде Bearer и bot-token бывают секреты. В журнал попадает только путь и обезличенные поля.

const SECRET_KEY =
  /pass(?:word)?|secret|token|authorization|cookie|totp|session|credential|init[-_]?data|api[-_]?key|private|(?:^|_)(?:code|otp|pin)$/i;

export function pathWithoutSearch(path: string): string {
  const query = path.indexOf('?');
  const hash = path.indexOf('#');
  let end = path.length;
  if (query !== -1) end = Math.min(end, query);
  if (hash !== -1) end = Math.min(end, hash);
  return path.slice(0, end);
}

export function redactString(value: string): string {
  return value
    .replace(/(?:bot)?\d{5,}:[A-Za-z0-9_-]{10,}/g, (match) =>
      match.startsWith('bot') ? 'bot[redacted]' : '[redacted]',
    )
    .replace(/bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/[?#][^\s]*/g, '');
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[depth]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value instanceof Error) return { name: value.name, message: redactString(value.message) };
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) return `[binary ${value.length}]`;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => redact(item, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).slice(0, 30)) {
      const item = (value as Record<string, unknown>)[key];
      out[key] = SECRET_KEY.test(key) ? '[redacted]' : redact(item, depth + 1);
    }
    return out;
  }
  return undefined;
}
