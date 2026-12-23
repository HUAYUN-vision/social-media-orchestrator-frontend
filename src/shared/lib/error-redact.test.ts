import { describe, expect, it } from 'vitest';

import { redact, redactString } from './error-redact';

describe('redact', () => {
  it('убирает секреты из ключей, query и bot token', () => {
    expect(
      redact({
        name: 'Ada',
        password: 'hunter2',
        token: 'secret',
        nested: { session: 'abc', note: 'open https://app.test/cb?code=1#row' },
        api: 'https://api.telegram.org/bot123456:ABCDEFGHIJKLMNOP_secret/sendMessage',
      }),
    ).toEqual({
      name: 'Ada',
      password: '[redacted]',
      token: '[redacted]',
      nested: { session: '[redacted]', note: 'open https://app.test/cb' },
      api: 'https://api.telegram.org/bot[redacted]/sendMessage',
    });
  });

  it('режет Bearer и не обходит объект глубже лимита', () => {
    expect(redactString('Authorization: Bearer abc.def')).toBe('Authorization: Bearer [redacted]');
    let deep: unknown = { ok: true };
    for (let i = 0; i < 8; i += 1) deep = { child: deep };
    expect(JSON.stringify(redact(deep))).toContain('[depth]');
  });
});
