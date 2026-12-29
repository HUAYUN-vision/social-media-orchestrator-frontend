// @vitest-environment node
import { createHmac } from 'node:crypto';

import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { profileCookie } from '@/auth/model';
import { activeSession, currentUser, signIn } from '@/auth/server/accounts';
import { enableFactor, prepareFactor } from '@/auth/server/factors';

import { telegramWebAppUser } from './telegram-webapp';
import { POST } from '../../app/auth/telegram/webapp/route';

const origin = 'https://example.test';
const botToken = '5768337691:AAH5YkoiEuPk8-FZa32hStHTqXiLPtAEhx8';
// Публичный пример из Telegram-Mini-Apps/init-data-golang. Токен тестовый.
const hmacSample =
  'query_id=AAHdF6IQAAAAAN0XohDhrOrc&user=%7B%22id%22%3A279058397%2C%22first_name%22%3A%22Vladislav%22%2C%22last_name%22%3A%22Kibenko%22%2C%22username%22%3A%22vdkfrost%22%2C%22language_code%22%3A%22ru%22%2C%22is_premium%22%3Atrue%7D&auth_date=1662771648&hash=c501b71e775f74ce10e377dea85a7ea24ecd640b223ea86dfe453e0eaed2e2b2';
const signatureSample =
  'user=%7B%22id%22%3A279058397%2C%22first_name%22%3A%22Vladislav%20%2B%20-%20%3F%20%5C%2F%22%2C%22last_name%22%3A%22Kibenko%22%2C%22username%22%3A%22vdkfrost%22%2C%22language_code%22%3A%22ru%22%2C%22is_premium%22%3Atrue%2C%22allows_write_to_pm%22%3Atrue%2C%22photo_url%22%3A%22https%3A%5C%2F%5C%2Ft.me%5C%2Fi%5C%2Fuserpic%5C%2F320%5C%2F4FPEE4tmP3ATHa57u6MqTDih13LTOiMoKoLDRG4PnSA.svg%22%7D&chat_instance=8134722200314281151&chat_type=private&auth_date=1733584787&hash=2174df5b000556d044f3f020384e879c8efcab55ddea2ced4eb752e93e7080d6&signature=zL-ucjNyREiHDE8aihFwpfR9aggP2xiAo3NSpfe-p7IbCisNlDKlo7Kb6G4D0Ao2mBrSgEk4maLSdv6MLIlADQ';

function signed(user: object, authDate = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams();
  params.set('auth_date', String(authDate));
  params.set('query_id', 'AAE');
  params.set('user', JSON.stringify(user));
  const entries = [...params.entries()].sort((left, right) => (left[0] < right[0] ? -1 : 1));
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secret)
    .update(entries.map(([key, value]) => key + '=' + value).join('\n'))
    .digest('hex');
  params.set('hash', hash);
  return params.toString();
}

function request(initData: string, requestOrigin = origin) {
  return new NextRequest(origin + '/auth/telegram/webapp', {
    method: 'POST',
    headers: { host: 'example.test', origin: requestOrigin, 'content-type': 'application/json' },
    body: JSON.stringify({ initData }),
  });
}

beforeEach(() => {
  vi.stubEnv('SITE_URL', origin);
  vi.stubEnv('AUTH_DB_PATH', ':memory:');
  vi.stubEnv('TELEGRAM_BOT_TOKEN', botToken);
  vi.stubEnv('TELEGRAM_CLIENT_ID', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('telegramWebAppUser', () => {
  it('принимает hash, подписанный токеном бота', () => {
    expect(telegramWebAppUser(hmacSample, 1662771648 * 1000)).toEqual({
      subject: '279058397',
      name: 'Vladislav Kibenko',
    });
  });

  it('принимает signature Telegram без токена бота', () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '');
    vi.stubEnv('TELEGRAM_CLIENT_ID', '7342037359');
    const user = telegramWebAppUser(signatureSample, 1733584787 * 1000);
    expect(user?.subject).toBe('279058397');
    expect(user?.name).toContain('Vladislav');
    expect(user?.name).toContain('Kibenko');
  });

  it('отклоняет чужой токен, чужой бот, повтор ключа и просрочку', () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '1:not-the-token');
    expect(telegramWebAppUser(hmacSample, 1662771648 * 1000)).toBeNull();
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '');
    vi.stubEnv('TELEGRAM_CLIENT_ID', '8881339738');
    expect(telegramWebAppUser(signatureSample, 1733584787 * 1000)).toBeNull();
    vi.stubEnv('TELEGRAM_BOT_TOKEN', botToken);
    expect(telegramWebAppUser(hmacSample + '&auth_date=1', 1662771648 * 1000)).toBeNull();
    expect(telegramWebAppUser(hmacSample, 1662771648 * 1000 + 86400 * 1000 + 1000)).toBeNull();
  });
});

describe('POST /auth/telegram/webapp', () => {
  it('создаёт сессию того же telegram-пользователя', async () => {
    const initData = signed({ id: 100, first_name: 'Ada', last_name: 'Lovelace' });
    const response = await POST(request(initData));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    const cookie = response.cookies.get('__Host-smo_session');
    const id = response.cookies.get(profileCookie)?.value;
    expect(cookie?.httpOnly).toBe(true);
    expect(currentUser(cookie?.value)).toMatchObject({ id, provider: 'telegram', name: 'Ada Lovelace' });
    const again = await POST(request(signed({ id: 100, first_name: 'Ada', last_name: 'Renamed' })));
    expect(again.cookies.get(profileCookie)?.value).toBe(id);
  });

  it('при включённом втором факторе просит код и не открывает сессию', async () => {
    const first = signIn('telegram', '42', 'Ada');
    if (!('token' in first)) throw new Error('Expected session');
    const session = activeSession(first.token, first.id);
    if (!session) throw new Error('Expected session id');
    prepareFactor(first.id, session);
    enableFactor(first.id);
    const response = await POST(request(signed({ id: 42, first_name: 'Ada' })));
    expect(await response.json()).toEqual({ verify: true });
    expect(response.cookies.get('__Host-smo_challenge')?.value).toBeTruthy();
    expect(response.cookies.has('__Host-smo_session')).toBe(false);
  });

  it('отклоняет чужой Origin и поддельную строку', async () => {
    expect((await POST(request(signed({ id: 7, first_name: 'No' }), 'https://evil.test'))).status).toBe(401);
    const rejected = await POST(request('user=%7B%22id%22%3A1%7D&auth_date=1&hash=' + 'ab'.repeat(32)));
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toEqual({ error: 'invalid' });
  });
});
