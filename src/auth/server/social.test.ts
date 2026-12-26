// @vitest-environment node
import { expect, it, vi } from 'vitest';

import { signIn, activeSession } from './accounts';
import { db } from './database';
import { begin, cancel, password, remove, status, telegramEvents, verifyCode } from './social';

const mock = vi.hoisted(() => ({
  id: 0,
  offline: false,
  connect: vi.fn(),
  handlers: [] as ((event: unknown) => void)[],
  logout: vi.fn(),
}));
vi.mock('teleproto/sessions', () => ({
  StringSession: class {
    save() {
      return 'sensitive-session';
    }
  },
}));
vi.mock('teleproto', () => {
  class User {
    id = ++mock.id;
    firstName = 'Alice';
  }
  class LoggedOut {}
  class LogOut {}
  return {
    Logger: class {},
    Api: { User, auth: { LogOut, LoggedOut } },
    TelegramClient: class {
      get connected() {
        return !mock.offline;
      }
      async connect() {
        mock.connect();
      }
      async destroy() {}
      async invoke(request: unknown) {
        if (!(request instanceof LogOut)) throw Error();
        await mock.logout();
        return new LoggedOut();
      }
      addEventHandler(fn: (event: unknown) => void) {
        mock.handlers.push(fn);
      }
      async signInUser(
        _: unknown,
        options: {
          phoneCode: () => Promise<string>;
          password: () => Promise<string>;
          onError: (err: unknown) => Promise<boolean>;
        },
      ) {
        while ((await options.phoneCode()) !== '01234') {
          if (await options.onError({ errorMessage: 'PHONE_CODE_INVALID' })) throw Error();
        }
        return this.signInUserWithQrCode(_, options);
      }
      async signInUserWithQrCode(_: unknown, options: { password: () => Promise<string> }) {
        if ((await options.password()) !== 'secret') throw Error();
        return new User();
      }
    },
  };
});

function setup(subject: string) {
  mock.id = 0;
  mock.offline = false;
  mock.connect.mockClear();
  mock.handlers.length = 0;
  mock.logout.mockClear();
  vi.stubEnv('AUTH_DB_PATH', ':memory:');
  vi.stubEnv('TELEGRAM_API_ID', '123');
  vi.stubEnv('TELEGRAM_API_HASH', 'hash');
  vi.stubEnv('TELEGRAM_SESSION_KEY', Buffer.alloc(32, 7).toString('base64'));
  const user = signIn('google', subject, 'Alice');
  if (!('token' in user)) throw Error();
  const { id, token } = user;
  const session = activeSession(token, id)!;
  return { id, session };
}

it('isolates login challenges, encrypted accounts and updates by owner', async () => {
  const { id, session } = setup('alice');
  for (let count = 1; count <= 2; count++) {
    expect(begin(id, session)).toBe(true);
    await vi.waitFor(() => expect(status(id, session).login?.password).toBe(true));
    expect(password('another-session', 'secret')).toBe(false);
    expect(password(session, 'secret')).toBe(true);
    await vi.waitFor(() => expect(status(id, session).accounts).toHaveLength(count));
  }
  expect(status('other', 'other').accounts).toEqual([]);
  const row = db().prepare('SELECT secret FROM telegram_accounts').get()!;
  expect(Buffer.from(row.secret as Uint8Array).includes('sensitive-session')).toBe(false);
  const handle = vi.fn();
  telegramEvents.on('update', handle);
  await remove('other', '1');
  mock.handlers[0]!('message');
  expect(handle).toHaveBeenCalledWith({ owner: id, telegramId: '1', update: 'message' });
  await remove(id, '1');
  mock.handlers[0]!('after removal');
  expect(handle).toHaveBeenCalledTimes(1);
  expect(mock.logout).toHaveBeenCalledTimes(1);
  expect(status(id, session).accounts).toHaveLength(1);
  await remove(id, '2');
  telegramEvents.off('update', handle);
  vi.unstubAllEnvs();
});

it('accepts a phone code only in the initiating session, retries and proceeds to 2FA', async () => {
  const { id, session } = setup('bob');
  expect(begin(id, session, '+12025550123')).toBe(true);
  await vi.waitFor(() => expect(status(id, session).login?.code).toBe(true));
  expect(verifyCode('other', '01234')).toBe(false);
  expect(password(session, 'secret')).toBe(false);
  expect(verifyCode(session, '00000')).toBe(true);
  await vi.waitFor(() => expect(status(id, session).login?.invalidCode).toBe(true));
  expect(verifyCode(session, '01234')).toBe(true);
  await vi.waitFor(() => expect(status(id, session).login?.password).toBe(true));
  expect(verifyCode(session, '01234')).toBe(false);
  expect(password(session, 'secret')).toBe(true);
  await vi.waitFor(() => expect(status(id, session).accounts).toHaveLength(1));
  await remove(id, '1');
  vi.unstubAllEnvs();
});

it('cancels a phone challenge and limits repeat requests', async () => {
  const { id, session } = setup('carol');
  expect(begin(id, session, '+12025550124')).toBe(true);
  await vi.waitFor(() => expect(status(id, session).login?.code).toBe(true));
  cancel(session);
  expect(verifyCode(session, '01234')).toBe(false);
  expect(begin(id, session, '+12025550124')).toBe(false);
  expect(status(id, session).login).toBeUndefined();
  vi.unstubAllEnvs();
});

it('keeps the encrypted session on logout failure and reconnects on retry', async () => {
  const { id, session } = setup('retry');
  expect(begin(id, session)).toBe(true);
  await vi.waitFor(() => expect(status(id, session).login?.password).toBe(true));
  password(session, 'secret');
  await vi.waitFor(() => expect(status(id, session).accounts).toHaveLength(1));
  mock.logout.mockRejectedValueOnce(new Error('network'));
  expect(await remove(id, '1')).toBe(false);
  expect(status(id, session).accounts).toHaveLength(1);
  mock.offline = true;
  expect(await remove(id, '1')).toBe(true);
  expect(mock.connect).toHaveBeenCalledTimes(2);
  expect(mock.logout).toHaveBeenCalledTimes(2);
  expect(status(id, session).accounts).toHaveLength(0);
  vi.unstubAllEnvs();
});

it('allows removal after the Telegram session was revoked externally', async () => {
  const { id, session } = setup('revoked');
  begin(id, session);
  await vi.waitFor(() => expect(status(id, session).login?.password).toBe(true));
  password(session, 'secret');
  await vi.waitFor(() => expect(status(id, session).accounts).toHaveLength(1));
  mock.logout.mockRejectedValueOnce(Object.assign(new Error(), { errorMessage: 'SESSION_REVOKED' }));
  expect(await remove(id, '1')).toBe(true);
  expect(status(id, session).accounts).toHaveLength(0);
  vi.unstubAllEnvs();
});
