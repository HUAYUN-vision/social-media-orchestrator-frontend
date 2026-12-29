// @vitest-environment node
import { generateKeyPairSync, sign } from 'node:crypto';
import { Script } from 'node:vm';

import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { profileCookie, providers, signedOut } from '@/auth/model';
import { currentUser, sessionSeconds, signIn } from '@/auth/server/accounts';
import { db } from '@/auth/server/database';
import { beginLogin, finishLogin } from '@/auth/server/oidc';

import { GET as start } from './[provider]/start/route';
import { GET as callback } from './callback/[provider]/route';
import { GET as session, POST as logout } from './session/route';

const origin = 'https://example.test';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

function jwt(payload: object) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const data = encode({ alg: 'RS256', kid: 'test' }) + '.' + encode(payload);
  return data + '.' + sign('sha256', Buffer.from(data), privateKey).toString('base64url');
}

function request(path: string, cookies: Record<string, string> = {}, method = 'GET') {
  const req = new NextRequest(origin + path, { method, headers: { host: 'example.test', origin } });
  for (const [key, value] of Object.entries(cookies)) req.cookies.set(key, value);
  return req;
}

beforeEach(() => {
  vi.stubEnv('SITE_URL', origin);
  vi.stubEnv('AUTH_DB_PATH', ':memory:');
  for (const provider of providers) {
    vi.stubEnv(provider.toUpperCase() + '_CLIENT_ID', '123');
    vi.stubEnv(provider.toUpperCase() + '_CLIENT_SECRET', 'test-secret');
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('OpenID Connect', () => {
  it('локально возвращает Google напрямую, а Telegram обменивает код с тем же адресом туннеля', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('TELEGRAM_DEV_ORIGIN', 'https://tunnel.example.test/');
    const local = 'http://localhost:3000';
    const google = await beginLogin(local, 'google');
    expect(google.url.searchParams.get('redirect_uri')).toBe('http://localhost:3000/auth/callback/google');

    const telegram = await beginLogin(local, 'telegram');
    const callbackUrl = 'https://tunnel.example.test/auth/callback/telegram';
    expect(telegram.url.searchParams.get('redirect_uri')).toBe(callbackUrl);
    const exchange = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ error: 'invalid_grant' }, { status: 400 }),
    );
    vi.stubGlobal('fetch', exchange);
    await expect(
      finishLogin(local, 'telegram', '?code=test&state=' + telegram.flow.state, telegram.flow),
    ).rejects.toThrow();
    expect(exchange).toHaveBeenCalledOnce();
    const body = new URLSearchParams(String(exchange.mock.calls[0]?.[1].body));
    expect(body.get('redirect_uri')).toBe(callbackUrl);
    expect(body.get('code_verifier')).toBe(telegram.flow.verifier);
    expect(body.get('client_id')).toBe('123');
    expect(body.has('client_secret')).toBe(false);
    const headers = new Headers(exchange.mock.calls[0]?.[1].headers);
    expect(headers.get('authorization')).toBe('Basic ' + Buffer.from('123:test-secret').toString('base64'));
    exchange.mockImplementationOnce(async () => Response.json({ error: 'invalid_grant' }, { status: 200 }));
    await expect(
      finishLogin(local, 'telegram', '?code=test&state=' + telegram.flow.state, telegram.flow),
    ).rejects.toThrow('Telegram token endpoint returned invalid_grant');

    vi.stubEnv('NODE_ENV', 'production');
    const deployed = await beginLogin(origin, 'telegram');
    expect(deployed.url.searchParams.get('redirect_uri')).toBe(origin + '/auth/callback/telegram');
  });

  it.each(providers)('проверяет ответ %s, создаёт профиль и отзывает сессию', async (provider) => {
    const context = { params: Promise.resolve({ provider }) };
    const init = await start(request('/auth/' + provider + '/start?locale=en'), context);
    const auth = new URL(init.headers.get('location')!);
    const flow = init.cookies.get('__Host-smo_flow')!;
    const path = '/auth/callback/' + provider;
    expect(auth.searchParams.get('redirect_uri')).toBe(origin + path);
    expect(auth.searchParams.get('code_challenge_method')).toBe('S256');
    expect(flow.httpOnly).toBe(true);
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: auth.origin,
      aud: '123',
      sub: 'account',
      name: 'Test User',
      iat: now,
      exp: now + 60,
      nonce: auth.searchParams.get('nonce') ?? undefined,
    };
    const network = vi.fn(async (url: string) => {
      if (url.endsWith('/token'))
        return Response.json({ id_token: jwt(claims), access_token: 'test', token_type: 'Bearer' });
      return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256' }] });
    });
    vi.stubGlobal('fetch', network);
    const finish = (state: string) =>
      callback(request(path + '?code=code&state=' + state, { [flow.name]: flow.value }), context);
    expect((await finish('wrong')).headers.get('location')).toBe(origin + '/en/login#failed');
    expect(network).not.toHaveBeenCalled();
    const state = auth.searchParams.get('state')!;
    const wrongKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey;
    network
      .mockResolvedValueOnce(Response.json({ id_token: jwt(claims), access_token: 'test', token_type: 'Bearer' }))
      .mockResolvedValueOnce(
        Response.json({ keys: [{ ...wrongKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256' }] }),
      );
    const rejected = await finish(state);
    expect(rejected.headers.get('location')).toBe(origin + '/en/login#failed');
    expect(rejected.cookies.has('__Host-smo_session')).toBe(false);
    network.mockClear();
    expect((await finish(state + '&state=other')).headers.get('location')).toBe(origin + '/en/login#failed');
    expect(network).not.toHaveBeenCalled();
    const result = await callback(
      request(path + '?code=code&state=' + state + '&state=' + state, { [flow.name]: flow.value }),
      context,
    );
    expect(result.headers.get('location')).toBe(origin + '/en/profile');
    expect(network).toHaveBeenCalledTimes(2);
    const cookie = result.cookies.get('__Host-smo_session')!;
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax' });
    const id = result.cookies.get(profileCookie)!.value;
    const jar = { [cookie.name]: cookie.value, [profileCookie]: id };
    const response = session(request('/auth/session', jar));
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toEqual({ user: { id, provider, name: 'Test User' }, providers });
    expect(logout(request('/auth/session', jar, 'POST')).status).toBe(403);
    jar[profileCookie] = signedOut;
    const crossSite = request('/auth/session', jar, 'POST');
    crossSite.headers.set('origin', 'https://other.example');
    expect(logout(crossSite).status).toBe(403);
    expect(logout(request('/auth/session', jar, 'POST')).status).toBe(204);
    expect(currentUser(cookie.value)).toBeNull();
  });

  it.each([987654321, '987654321'])('входит в аккаунт миниаппа по публичному id %s, а не по sub', async (id) => {
    const mini = signIn('telegram', '987654321', 'Mini');
    if (!('token' in mini)) throw new Error('Expected session');
    const context = { params: Promise.resolve({ provider: 'telegram' }) };
    const init = await start(request('/auth/telegram/start?locale=en'), context);
    const auth = new URL(init.headers.get('location')!);
    const flow = init.cookies.get('__Host-smo_flow')!;
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: auth.origin,
      aud: '123',
      sub: '1234123412341234123',
      id,
      name: 'Mini',
      iat: now,
      exp: now + 60,
    };
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/token')) {
        return Response.json({ id_token: jwt(claims), access_token: 'test', token_type: 'Bearer' });
      }
      return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256' }] });
    });
    const result = await callback(
      request('/auth/callback/telegram?code=code&state=' + auth.searchParams.get('state'), { [flow.name]: flow.value }),
      context,
    );
    expect(result.headers.get('location')).toBe(origin + '/en/profile');
    expect(result.cookies.get(profileCookie)?.value).toBe(mini.id);
  });

  it('переносит старый вход PWA на публичный id и склеивает уже созданные профили', () => {
    const pwaOnly = signIn('telegram', '1234123412341234125', 'PWA');
    if (!('token' in pwaOnly)) throw new Error('Expected session');
    expect(signIn('telegram', '987654323', 'Mini', null, '1234123412341234125').id).toBe(pwaOnly.id);
    expect(signIn('telegram', '987654323', 'Mini').id).toBe(pwaOnly.id);

    const mini = signIn('telegram', '987654322', 'Mini');
    const pwa = signIn('telegram', '1234123412341234124', 'PWA');
    if (!('token' in mini) || !('token' in pwa)) throw new Error('Expected session');
    db().prepare('UPDATE users SET display_name = ? WHERE id = ?').run('Публичное', pwa.id);
    const joined = signIn('telegram', '987654322', 'Mini', null, '1234123412341234124');
    expect(joined.id).toBe(pwa.id);
    expect(currentUser(mini.token)?.id).toBe(pwa.id);
    expect(currentUser(mini.token)?.name).toBe('Публичное');
    expect(signIn('telegram', '987654322', 'Again').id).toBe(pwa.id);
    expect(db().prepare('SELECT id FROM users WHERE id = ?').get(mini.id)).toBeUndefined();
    const google = signIn('google', '1234123412341234999', 'Google');
    const separate = signIn('telegram', '987654324', 'Other', null, '1234123412341234999');
    expect(separate.id).not.toBe(google.id);
  });

  it('переиспользует аккаунт только внутри провайдера и ограничивает срок сессии', () => {
    vi.useFakeTimers();
    const first = signIn('google', 'same', 'First');
    if (!('token' in first)) throw new Error('Expected session');
    expect(signIn('google', 'same', 'Renamed').id).toBe(first.id);
    expect(signIn('telegram', 'same', 'Renamed').id).not.toBe(first.id);
    expect(currentUser(first.token)?.name).toBe('Renamed');
    vi.advanceTimersByTime(sessionSeconds * 1000);
    expect(currentUser(first.token)).toBeNull();
  });

  it('возвращает страницу, которая забирает код Telegram из фрагмента, и не стирает cookie входа', async () => {
    const context = { params: Promise.resolve({ provider: 'telegram' }) };
    const init = await start(request('/auth/telegram/start?locale=ru'), context);
    const flow = init.cookies.get('__Host-smo_flow')!;
    const pending = await callback(request('/auth/callback/telegram', { [flow.name]: flow.value }), context);
    expect(pending.status).toBe(200);
    expect(pending.headers.get('content-type')).toContain('text/html');
    expect(pending.cookies.get(flow.name)).toBeUndefined();
    const html = await pending.text();
    expect(html).toContain('tgAuthResult');
    expect(html).not.toContain(flow.value);
    const script = html.slice(html.indexOf('<script>') + '<script>'.length, html.indexOf('</script>'));
    expect(() => new Script(script)).not.toThrow();
  });

  it('не показывает ненастроенного провайдера', async () => {
    vi.stubEnv('GOOGLE_CLIENT_SECRET', '');
    expect(await session(request('/auth/session')).json()).toEqual({ user: null, providers: ['telegram'] });
  });
});
