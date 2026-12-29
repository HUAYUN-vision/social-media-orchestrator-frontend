import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';

import QRCode from 'qrcode';
import { Api, TelegramClient, Logger } from 'teleproto';
import { StringSession } from 'teleproto/sessions';

import { attachAutomations } from '@/automation/runtime';

import { db } from './database';

type Login = {
  controller: AbortController;
  client: TelegramClient;
  qr?: string;
  code?: (value: string) => void;
  invalidCode?: boolean;
  password?: (value: string) => void;
  failed?: boolean;
  timer?: NodeJS.Timeout;
};
type Runtime = {
  clients: Map<string, TelegramClient>;
  logins: Map<string, Login>;
  events: EventEmitter;
  started: boolean;
};
const root = globalThis as typeof globalThis & { telegramRuntime?: Runtime };
const state: Runtime = (root.telegramRuntime ??= {
  clients: new Map(),
  logins: new Map(),
  events: new EventEmitter(),
  started: false,
});
export const telegramEvents = state.events;

function config() {
  const apiId = Number(process.env.TELEGRAM_API_ID);
  const apiHash = process.env.TELEGRAM_API_HASH;
  const key = Buffer.from(process.env.TELEGRAM_SESSION_KEY ?? '', 'base64');
  if (Number.isSafeInteger(apiId) && apiId > 0 && apiHash && key.length === 32) return { apiId, apiHash, key };
}
function table() {
  const connection = db();
  connection.exec(`CREATE TABLE IF NOT EXISTS telegram_accounts(
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 telegram_id TEXT NOT NULL,name TEXT NOT NULL,secret BLOB NOT NULL,
 PRIMARY KEY(user_id,telegram_id))`);
  return connection;
}
function encrypt(value: string, key: Buffer, id: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(id));
  return Buffer.concat([iv, cipher.update(value, 'utf8'), cipher.final(), cipher.getAuthTag()]);
}
function decrypt(value: Buffer, key: Buffer, id: string) {
  const cipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12));
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(value.subarray(-16));
  return Buffer.concat([cipher.update(value.subarray(12, -16)), cipher.final()]).toString();
}
function create(session: StringSession) {
  const { apiId, apiHash } = config()!;
  const baseLogger = new Logger();
  baseLogger.handler = () => {};
  const client = new TelegramClient(session, apiId, apiHash, {
    baseLogger,
    deviceModel: 'Social Media Orchestrator',
    connectionRetries: 4,
    requestRetries: 2,
    floodSleepThreshold: 0,
  });

  return client;
}
async function close(client: TelegramClient, logout = false) {
  if (logout && client.connected) await client.invoke(new Api.auth.LogOut()).catch(() => null);
  await client.destroy().catch(() => null);
}
function listen(owner: string, telegramId: string, client: TelegramClient, fresh = false) {
  const id = owner + ':' + telegramId;
  const old = state.clients.get(id);
  state.clients.set(id, client);
  client.addEventHandler((update) => {
    if (state.clients.get(id) === client) telegramEvents.emit('update', { owner, telegramId, update });
  });
  attachAutomations(owner, telegramId, client, () => state.clients.get(id) === client);
  if (old && old !== client) void close(old, fresh);
}

const restoring = new Set<string>();
const removing = new Set<string>();
async function restore(owner: string, telegramId: string, secret: Buffer, key: Buffer) {
  const id = owner + ':' + telegramId;
  if (removing.has(id) || restoring.has(id) || state.clients.get(id)?.connected) return;
  restoring.add(id);
  let client: TelegramClient | undefined;
  try {
    const saved = decrypt(secret, key, id);
    client = create(new StringSession(saved));
    await client.connect();
    const user = await client.getMe();
    if (
      removing.has(id) ||
      user.id.toString() !== telegramId ||
      !table()
        .prepare('SELECT 1 FROM telegram_accounts WHERE user_id=? AND telegram_id=? AND secret=?')
        .get(owner, telegramId, secret)
    )
      throw Error();
    listen(owner, telegramId, client);
  } catch {
    if (client) await close(client);
  } finally {
    restoring.delete(id);
  }
}
export function startTelegram() {
  const settings = config();
  if (!settings || state.started) return;
  function sync() {
    for (const row of table().prepare('SELECT * FROM telegram_accounts').all()) {
      void restore(String(row.user_id), String(row.telegram_id), Buffer.from(row.secret as Uint8Array), settings!.key);
    }
  }
  sync();
  state.started = true;
  setInterval(sync, 60000).unref();
}

export function status(owner: string, session: string) {
  const login = state.logins.get(session);
  const accounts = table()
    .prepare('SELECT telegram_id AS telegramId,name FROM telegram_accounts WHERE user_id=?')
    .all(owner)
    .map((row) => ({
      telegramId: String(row.telegramId),
      name: String(row.name),
      online: !!state.clients.get(owner + ':' + row.telegramId)?.connected,
    }));
  return {
    id: owner,
    configured: !!config(),
    accounts,
    login: login && {
      qr: login.qr,
      code: !!login.code,
      invalidCode: login.invalidCode,
      password: !!login.password,
      failed: login.failed,
    },
  };
}
export function cancel(session: string) {
  const login = state.logins.get(session);
  if (!login) return;
  state.logins.delete(session);
  clearTimeout(login.timer);
  login.controller.abort();
  login.code?.('');
  login.password?.('');
  void close(login.client, true);
}

const cooldown = new Set<string>();

export function begin(owner: string, session: string, phone?: string) {
  const settings = config();
  if (!settings || (state.logins.has(session) && !state.logins.get(session)?.failed) || state.logins.size >= 50)
    return false;
  if (phone) {
    const keys = [owner, phone];
    if (keys.some((key) => cooldown.has(key))) return false;
    keys.forEach((key) => cooldown.add(key));
    setTimeout(() => keys.forEach((key) => cooldown.delete(key)), 60000).unref();
  }
  cancel(session);
  const saved = new StringSession('');
  const client = create(saved);
  const login: Login = { client, controller: new AbortController() };
  state.logins.set(session, login);
  const active = () => state.logins.get(session) === login;
  login.timer = setTimeout(() => {
    if (active()) cancel(session);
  }, 180000);
  async function connect() {
    await client.connect();
    if (!active()) throw Error();
    function waitFor(field: 'code' | 'password') {
      if (!active()) throw Error();
      login.qr = undefined;
      return new Promise<string>((resolve, reject) => {
        login[field] = (value) => (value ? resolve(value) : reject(Error()));
      });
    }
    const credentials = { apiId: settings!.apiId, apiHash: settings!.apiHash };
    const password = async () => waitFor('password');
    let attempts = 0;
    const user = phone
      ? await client.signInUser(credentials, {
          phoneNumber: phone,
          phoneCode: async () => waitFor('code'),
          password,
          onError: async (error) => {
            if (active() && 'errorMessage' in error && error.errorMessage === 'PHONE_CODE_INVALID' && ++attempts < 3) {
              login.invalidCode = true;
              return false;
            }
            return true;
          },
        })
      : await client.signInUserWithQrCode(credentials, {
          abortSignal: login.controller.signal,
          qrCode: async ({ token }) => {
            if (!active()) throw Error();
            const qr = await QRCode.toDataURL('tg://login?token=' + token.toString('base64url'), { width: 440 });
            if (!login.password) login.qr = qr;
          },
          password,
          onError: async () => true,
        });
    if (
      !active() ||
      !(user instanceof Api.User) ||
      !db().prepare('SELECT 1 FROM sessions WHERE id=? AND user_id=? AND expires>?').get(session, owner, Date.now())
    )
      throw Error();
    const telegramId = user.id.toString();
    const name =
      [user.firstName, user.lastName, user.username && '@' + user.username].filter(Boolean).join(' ') || telegramId;
    const secret = encrypt(saved.save(), settings!.key, owner + ':' + telegramId);
    table()
      .prepare('INSERT OR REPLACE INTO telegram_accounts(user_id,telegram_id,name,secret) VALUES(?,?,?,?)')
      .run(owner, telegramId, name, secret);
    listen(owner, telegramId, client, true);
    clearTimeout(login.timer);
    state.logins.delete(session);
  }
  void connect().catch(() => {
    login.failed = true;
    login.code = undefined;
    login.qr = undefined;
    login.password = undefined;
    if (active()) void close(client, true);
  });
  return true;
}
export function verifyCode(session: string, value: string) {
  const login = state.logins.get(session);
  if (!login?.code) return false;
  login.code(value);
  login.code = undefined;
  login.invalidCode = false;
  return true;
}
export function password(session: string, value: string) {
  const login = state.logins.get(session);
  if (!login?.password) return false;
  login.password(value);
  login.password = undefined;
  return true;
}
export async function remove(owner: string, telegramId: string): Promise<boolean> {
  const id = owner + ':' + telegramId;
  if (removing.has(id)) return false;
  const row = table()
    .prepare('SELECT secret FROM telegram_accounts WHERE user_id=? AND telegram_id=?')
    .get(owner, telegramId);
  if (!row) return true;
  const secret = Buffer.from(row.secret as Uint8Array);
  removing.add(id);
  const existing = state.clients.get(id);
  let client = existing;
  try {
    if (!client?.connected) {
      const settings = config();
      if (!settings) return false;
      client = create(new StringSession(decrypt(secret, settings.key, id)));
      await client.connect();
    }
    try {
      const result = await client.invoke(new Api.auth.LogOut());
      if (!(result instanceof Api.auth.LoggedOut)) return false;
    } catch (error) {
      // A retry can reach Telegram after the previous logout response was lost.
      if (!(
        error instanceof Error &&
        'errorMessage' in error &&
        ['SESSION_REVOKED', 'SESSION_EXPIRED', 'AUTH_KEY_UNREGISTERED'].includes(String(error.errorMessage))
      ))
        return false;
    }
    // A concurrent login may already have replaced this session.
    const deleted = table()
      .prepare('DELETE FROM telegram_accounts WHERE user_id=? AND telegram_id=? AND secret=?')
      .run(owner, telegramId, secret);
    if (!deleted.changes) return false;
    if (existing && state.clients.get(id) === existing) {
      state.clients.delete(id);
      await close(existing);
    }
    return true;
  } catch {
    return false;
  } finally {
    if (client && client !== existing) await close(client);
    removing.delete(id);
  }
}

export function connectedAccount(owner: string, account: string) {
  const client = state.clients.get(owner + ':' + account);
  return client?.connected ? client : undefined;
}
