// @vitest-environment node
import { randomUUID } from 'node:crypto';

import { NextRequest } from 'next/server';
import { TOTP } from 'otpauth';
import sharp from 'sharp';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { profileCookie, type Account } from '@/auth/model';
import { currentUser, finishLink, signIn } from '@/auth/server/accounts';

import { GET as getAccount, POST as update } from './account/route';
import { POST as automate } from './automations/route';
import { POST as instagram } from './instagram/route';
import { GET as getPhoto } from './photo/route';
import { POST as profile } from './profile/route';
import { GET as session } from './session/route';
import { POST as social } from './social/route';
import { POST as verify } from './verify/route';

const origin = 'https://example.test';
const cookie = '__Host-smo_session';

beforeEach(() => {
  vi.stubEnv('AUTH_DB_PATH', ':memory:');
  vi.stubEnv('SITE_URL', origin);
  vi.stubEnv('TELEGRAM_CLIENT_ID', '123');
  vi.stubEnv('TELEGRAM_CLIENT_SECRET', 'secret');
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function login(subject: string = randomUUID(), device: string | null = 'Chrome') {
  const result = signIn('google', subject, 'Alice', device);
  if (!('token' in result)) throw new Error('Expected session');
  return { ...result, subject };
}

type Session = ReturnType<typeof login>;

function request(user: Session, body?: FormData | object, path = '/auth/account') {
  const req = new NextRequest(origin + path, {
    headers: { origin, host: 'example.test' },
    method: body ? 'POST' : 'GET',
    body: body instanceof FormData ? body : JSON.stringify(body),
  });
  req.cookies.set(cookie, user.token);
  req.cookies.set(profileCookie, user.id);
  return req;
}

async function details(user: Session): Promise<Account> {
  const response = getAccount(request(user));
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  const data = await response.json();
  expect(data.id).toBe(user.id);
  return data.account;
}

function act(user: Session, command: object, code = '') {
  return update(request(user, { id: user.id, command, code }));
}

async function setup(user: Session) {
  const { setup } = await (await act(user, { action: 'setup' })).json();
  expect(setup.qr).toMatch(/^data:image\/png;base64,/);
  const pending = await details(user);
  expect(pending.protected).toBe(false);
  expect(pending.prompts).toEqual([]);
  return new TOTP({ secret: setup.secret });
}

async function enable(user: Session) {
  const totp = await setup(user);
  const { account, codes } = await (await act(user, { action: 'enable' }, totp.generate())).json();
  expect(account.protected).toBe(true);
  expect(account.prompts).toEqual([
    'login',
    'revoke',
    'policy',
    'methods',
    'socialAccounts',
    'createRule',
    'editRule',
    'deleteRule',
  ]);
  expect(codes).toHaveLength(8);
  expect(JSON.stringify(await details(user))).not.toContain(totp.secret.base32);
  return { totp, codes };
}

function challenge(user: Session) {
  const pending = signIn('google', user.subject, 'Alice');
  if (!('challenge' in pending)) throw new Error('Expected challenge');
  return (code: string) => {
    const req = request(user, { code }, '/auth/verify');
    req.cookies.delete(cookie);
    req.cookies.set('__Host-smo_challenge', pending.challenge);
    return verify(req);
  };
}

it('сохраняет имя при повторном входе, обрабатывает и удаляет фото, проверяет владельца', async () => {
  const user = login();
  const data = new FormData();
  data.set('name', '  Новое имя  ');
  data.set('id', user.id);
  data.set('photo', new File(['<svg/>'], 'fake.png', { type: 'image/png' }));
  expect((await profile(request(user, data))).status).toBe(400);
  const png = await sharp({ create: { width: 300, height: 400, channels: 3, background: 'red' } })
    .png()
    .toBuffer();
  data.set('photo', new Blob([new Uint8Array(png)]), 'image.png');
  const saved = await (await profile(request(user, data))).json();
  expect(saved.user.photoData).toMatch(/^data:image\/webp;base64,/);
  const check = request(user, undefined, '/auth/session');
  expect((await session(check).json()).user).toEqual(saved.user);
  check.headers.set('x-avatar-version', saved.user.photo);
  const unchanged = (await session(check).json()).user;
  expect(unchanged?.photo).toBe(saved.user.photo);
  expect(unchanged).not.toHaveProperty('photoData');
  const replaced = await (await profile(request(user, data))).json();
  expect(replaced.user.photo).not.toBe(saved.user.photo);
  expect((await session(check).json()).user).toEqual(replaced.user);
  expect(currentUser(login(user.subject).token)?.name).toBe('Новое имя');
  const path = '/auth/photo?v=' + currentUser(user.token)?.photo;
  const image = getPhoto(request(user, undefined, path));
  expect(image.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable');
  expect(await sharp(await image.arrayBuffer()).metadata()).toMatchObject({ width: 256, height: 256, format: 'webp' });
  const foreign = getPhoto(request(login(), undefined, path));
  expect(foreign.status).toBe(404);
  expect(foreign.headers.get('Cache-Control')).toContain('no-store');
  data.delete('photo');
  data.set('remove', 'true');
  await profile(request(user, data));
  expect((await session(check).json()).user).toEqual({ id: user.id, name: 'Новое имя', provider: 'google' });
  expect(getPhoto(request(user, undefined, path)).status).toBe(404);
});

it('определяет Mac для старой сессии и сохраняет устройство только для неё', async () => {
  const first = login(randomUUID(), null);
  const second = login(first.subject, null);
  expect((await details(first)).sessions[0]?.device).toBeNull();

  const req = request(first);
  req.headers.set(
    'user-agent',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  );
  const { account } = await getAccount(req).json();
  expect(account.sessions[0]).toMatchObject({ current: true, device: 'Safari · Mac' });
  expect((await details(second)).sessions).toMatchObject([
    { current: true, device: null },
    { current: false, device: 'Safari · Mac' },
  ]);
  req.headers.set('user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/130.0');
  expect((await getAccount(req).json()).account.sessions[0].device).toBe('Safari · Mac');
});

it('не раскрывает чужие сессии, проверяет origin и отзывает только выбранную сессию', async () => {
  const first = login();
  const second = login(first.subject, 'iPhone');
  const other = login();
  const { sessions } = await details(first);
  expect(sessions).toHaveLength(2);
  expect(sessions[0]).toMatchObject({ current: true, device: 'Chrome' });
  expect(sessions[1]).toMatchObject({ current: false, device: 'iPhone' });
  const command = { action: 'revoke', target: sessions[1]!.id };
  const foreign = request(first, { id: first.id, command });
  foreign.headers.set('origin', 'https://other.example');
  expect((await update(foreign)).ok).toBe(false);
  await act(other, command);
  expect(currentUser(second.token)).not.toBeNull();
  await act(first, command);
  expect(getAccount(request(second)).status).toBe(401);
  expect(currentUser(first.token)).not.toBeNull();
  await act(first, { action: 'revoke', target: sessions[0]!.id });
  expect(currentUser(first.token)).toBeNull();
});

it('привязывает способ входа однократно, отклоняет другую сессию и занятый профиль', async () => {
  const first = login();
  const second = login(first.subject);
  const subject = randomUUID();
  async function start(user: Session) {
    const response = await act(user, { action: 'link', provider: 'telegram', locale: 'ru' });
    const { url } = await response.json();
    const state = new URL(url).searchParams.get('state')!;
    expect(response.cookies.get('__Host-smo_flow')?.httpOnly).toBe(true);
    return (session: Session) => finishLink(session.token, session.id, state, 'telegram', subject);
  }
  expect((await start(first))(second)).toBe('failed');
  const complete = await start(first);
  expect(complete(first)).toBe('linked');
  expect(complete(first)).toBe('failed');
  const linked = signIn('telegram', subject, 'Other name');
  expect(linked.id).toBe(first.id);
  expect(currentUser(first.token)?.name).toBe('Alice');
  const other = login();
  expect((await start(other))(other)).toBe('conflict');
  expect((await details(other)).linked).toEqual(['google']);
});

it('привязывает настройку к сессии и ограничивает срок действия', async () => {
  const first = login();
  const second = login(first.subject);
  const totp = await setup(first);
  const command = { action: 'enable' };
  expect((await act(second, command, totp.generate())).ok).toBe(false);
  vi.advanceTimersByTime(600000);
  expect((await act(first, command, totp.generate())).ok).toBe(false);
  expect((await details(first)).protected).toBe(false);
});

it('запрашивает свежий код при отзыве сессии и привязке, не принимает повторно', async () => {
  const user = login();
  const second = login(user.subject);
  const { totp, codes } = await enable(user);
  const command = { action: 'revoke', target: (await details(user)).sessions[1]!.id };
  expect((await act(user, command)).ok).toBe(false);
  expect((await act(user, command, codes[0])).ok).toBe(false);
  expect((await act(user, command, totp.generate())).ok).toBe(false);
  expect(currentUser(second.token)).not.toBeNull();
  vi.advanceTimersByTime(30000);
  expect((await act(user, command, totp.generate())).ok).toBe(true);
  expect(currentUser(second.token)).toBeNull();
  const link = { action: 'link', provider: 'telegram', locale: 'ru' };
  expect((await act(user, link, totp.generate())).ok).toBe(false);
  vi.advanceTimersByTime(30000);
  expect((await act(user, link, totp.generate())).ok).toBe(true);
});

it('создаёт сессию только после второго шага, принимает одноразовые резервные коды', async () => {
  const user = login();
  const { totp, codes } = await enable(user);
  const verifyLogin = challenge(user);
  expect((await details(user)).sessions).toHaveLength(1);
  expect((await verifyLogin('bad')).cookies.has(cookie)).toBe(false);
  vi.advanceTimersByTime(30000);
  const response = await verifyLogin(totp.generate());
  expect(currentUser(response.cookies.get(cookie)?.value)?.id).toBe(user.id);
  expect((await verifyLogin(codes[0])).ok).toBe(false);
  expect((await challenge(user)(codes[0])).ok).toBe(true);
  expect((await challenge(user)(codes[0])).ok).toBe(false);
  expect((await act(user, { action: 'disable' }, codes[0])).ok).toBe(false);
  expect((await act(user, { action: 'disable' }, codes[1])).ok).toBe(true);
  expect(login(user.subject).id).toBe(user.id);
});

it('ограничивает попытки на аккаунт и отклоняет просроченный второй шаг', async () => {
  const user = login();
  const { totp } = await enable(user);
  const verifyLogin = challenge(user);
  for (let i = 0; i < 5; i++) await verifyLogin('bad');
  expect((await challenge(user)(totp.generate())).status).toBe(429);
  vi.advanceTimersByTime(300000);
  expect((await verifyLogin(totp.generate())).ok).toBe(false);
  expect((await challenge(user)(totp.generate())).ok).toBe(true);
});

it('при подключении 2FA отменяет начатые ранее привязки', async () => {
  const user = login();
  const response = await act(user, { action: 'link', provider: 'telegram', locale: 'en' });
  const state = new URL((await response.json()).url).searchParams.get('state')!;
  await enable(user);
  expect(finishLink(user.token, user.id, state, 'telegram', randomUUID())).toBe('failed');
});

it('возвращает пользователя в настройки после привязки и требует второй шаг при входе через новый способ', async () => {
  const user = login();
  const { totp } = await enable(user);
  vi.advanceTimersByTime(30000);
  const response = await act(user, { action: 'link', provider: 'telegram', locale: 'ru' }, totp.generate());
  const flow = response.cookies.get('__Host-smo_flow')!;
  const oidc = await import('@/auth/server/oidc');
  const callback = (await import('./callback/[provider]/route')).GET;
  const { GET: start } = await import('./[provider]/start/route');
  const subject = randomUUID();
  const mock = vi.spyOn(oidc, 'finishLogin').mockResolvedValue({ subject, name: 'Telegram' });
  try {
    const context = { params: Promise.resolve({ provider: 'telegram' }) };
    const link = request(user, undefined, '/auth/callback/telegram?code=code');
    link.cookies.set(flow.name, flow.value);
    const linked = await callback(link, context);
    expect(linked.headers.get('location')).toBe(origin + '/ru/profile/security#linked');
    expect(linked.cookies.has(cookie)).toBe(false);
    const loginFlow = (await start(request(user, undefined, '/auth/telegram/start?locale=ru'), context)).cookies.get(
      flow.name,
    )!;
    const second = request(user, undefined, '/auth/callback/telegram?code=code');
    second.cookies.delete(cookie);
    second.cookies.delete(profileCookie);
    second.cookies.set(flow.name, loginFlow.value);
    const result = await callback(second, context);
    expect(result.headers.get('location')).toBe(origin + '/ru/login#verify');
    expect(result.cookies.has(cookie)).toBe(false);
    expect(result.cookies.get('__Host-smo_challenge')).toMatchObject({ httpOnly: true, secure: true, maxAge: 300 });
  } finally {
    mock.mockRestore();
  }
});

it('запрашивает код только в отмеченных случаях и всегда при отключении проверки', async () => {
  const user = login();
  const { totp } = await enable(user);
  expect((await act(user, { action: 'prompts', point: 'login', enabled: false })).ok).toBe(false);

  vi.advanceTimersByTime(30000);
  expect((await act(user, { action: 'prompts', point: 'login', enabled: false }, totp.generate())).ok).toBe(true);
  const next = signIn('google', user.subject, 'Renamed', 'iPhone');
  expect(next).toMatchObject({ id: user.id });
  expect('token' in next).toBe(true);
  expect(currentUser('token' in next ? next.token : undefined)?.name).toBe('Alice');

  vi.advanceTimersByTime(30000);
  expect((await act(user, { action: 'prompts', point: 'policy', enabled: false }, totp.generate())).ok).toBe(true);
  expect((await act(user, { action: 'prompts', point: 'methods', enabled: false })).ok).toBe(true);
  expect((await act(user, { action: 'link', provider: 'telegram', locale: 'ru' })).ok).toBe(true);
  expect((await act(user, { action: 'prompts', point: 'policy', enabled: true })).ok).toBe(true);
  expect((await act(user, { action: 'prompts', point: 'methods', enabled: true })).ok).toBe(false);

  expect((await act(user, { action: 'disable' })).ok).toBe(false);
  vi.advanceTimersByTime(30000);
  expect((await act(user, { action: 'disable' }, totp.generate())).ok).toBe(true);
  const cleared = await details(user);
  expect(cleared.protected).toBe(false);
  expect(cleared.prompts).toEqual([]);
});

it('для текущей сессии код нужен всегда, а для сессии другого устройства — по пункту', async () => {
  const user = login();
  const second = login(user.subject, 'iPhone');
  const { totp } = await enable(user);
  const sessions = await details(user);
  const current = sessions.sessions.find((item) => item.current)!;
  const other = sessions.sessions.find((item) => !item.current)!;
  expect((await act(user, { action: 'revoke', target: current.id })).ok).toBe(false);
  expect((await act(user, { action: 'revoke', target: other.id })).ok).toBe(false);

  vi.advanceTimersByTime(30000);
  expect((await act(user, { action: 'prompts', point: 'revoke', enabled: false }, totp.generate())).ok).toBe(true);
  expect((await act(user, { action: 'revoke', target: other.id })).ok).toBe(true);
  expect(currentUser(second.token)).toBeNull();
  expect((await act(user, { action: 'revoke', target: current.id })).ok).toBe(false);
  vi.advanceTimersByTime(30000);
  expect((await act(user, { action: 'revoke', target: current.id }, totp.generate())).ok).toBe(true);
  expect(currentUser(user.token)).toBeNull();
});

it('отвязывает способ входа с кодом и оставляет хотя бы один', async () => {
  const user = login();
  const { totp } = await enable(user);
  vi.advanceTimersByTime(30000);
  const response = await act(user, { action: 'link', provider: 'telegram', locale: 'ru' }, totp.generate());
  const state = new URL((await response.json()).url).searchParams.get('state')!;
  expect(finishLink(user.token, user.id, state, 'telegram', randomUUID())).toBe('linked');
  expect((await details(user)).linked.sort()).toEqual(['google', 'telegram']);

  expect((await act(user, { action: 'unlink', provider: 'telegram' })).ok).toBe(false);
  vi.advanceTimersByTime(30000);
  expect((await act(user, { action: 'unlink', provider: 'telegram' }, totp.generate())).ok).toBe(true);
  expect((await details(user)).linked).toEqual(['google']);
  vi.advanceTimersByTime(30000);
  expect((await act(user, { action: 'unlink', provider: 'google' }, totp.generate())).ok).toBe(false);
  expect((await details(user)).linked).toEqual(['google']);
});

it('requires the selected action code for social connections and automation mutations', async () => {
  const user = login();
  const { totp } = await enable(user);
  vi.stubEnv('INSTAGRAM_APP_ID', 'test');
  vi.stubEnv('INSTAGRAM_APP_SECRET', 'secret');
  vi.stubEnv('INSTAGRAM_TOKEN_KEY', Buffer.alloc(32, 1).toString('base64'));
  for (const action of ['start', 'phone', 'remove']) {
    const res = await social(request(user, { id: user.id, action, phone: '+12345678901', telegramId: '1' }));
    expect(res.status).toBe(428);
    expect(await res.json()).toMatchObject({ point: 'socialAccounts' });
  }
  for (const action of ['connect', 'remove']) {
    expect((await instagram(request(user, { id: user.id, action, locale: 'ru', account: '1' }))).status).toBe(428);
  }
  const id = randomUUID();
  const rule = {
    name: 'Draft',
    account: '1',
    enabled: false,
    trigger: 'message',
    scope: 'all',
    keywords: '',
    whole: false,
    include: [],
    exclude: [],
    time: '09:00',
    zone: 'UTC',
    weekdays: false,
    actions: [{ kind: 'reply', target: '', text: 'Hi' }],
  };
  for (const [command, point] of [
    [{ op: 'save', rule }, 'createRule'],
    [{ op: 'save', id, rule }, 'editRule'],
    [{ op: 'pause', id }, 'editRule'],
    [{ op: 'delete', id }, 'deleteRule'],
  ] as const) {
    const res = await automate(request(user, { owner: user.id, ...command }));
    expect(res.status).toBe(428);
    expect(await res.json()).toMatchObject({ point });
  }
  const remove = () => request(user, { id: user.id, action: 'remove', account: '1' });
  vi.setSystemTime(Date.now() + 30000);
  const approved = remove();
  approved.headers.set('x-authenticator-code', totp.generate());
  expect((await instagram(approved)).ok).toBe(true);
  const reused = remove();
  reused.headers.set('x-authenticator-code', totp.generate());
  expect(await (await instagram(reused)).json()).toMatchObject({ error: 'invalid' });
  vi.setSystemTime(Date.now() + 30000);
  expect((await act(user, { action: 'prompts', point: 'socialAccounts', enabled: false }, totp.generate())).ok).toBe(
    true,
  );
  expect((await instagram(remove())).ok).toBe(true);
  expect((await automate(request(user, { owner: user.id, op: 'delete', id }))).status).toBe(428);
});
