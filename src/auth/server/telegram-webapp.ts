import { createHmac, createPublicKey, timingSafeEqual, verify, type KeyObject } from 'node:crypto';

// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
// Подпись живёт сутки: initData выдаётся при открытии миниаппа и не обновляется.
const maxAgeSeconds = 86400;
const productionKey = 'e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d';
const testKey = '40055058a4ee38156a06562e52eece92a771bcd8346a8c4615cb7376eddf72ec';
const ed25519Prefix = Buffer.from('302a300506032b6570032100', 'hex');

export type TelegramWebAppUser = { subject: string; name: string };

function ed25519Key(hex: string): KeyObject {
  return createPublicKey({
    key: Buffer.concat([ed25519Prefix, Buffer.from(hex, 'hex')]),
    format: 'der',
    type: 'spki',
  });
}

const telegramKeys = [ed25519Key(productionKey), ed25519Key(testKey)];

function configuredBots() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? '';
  const clientId = process.env.TELEGRAM_CLIENT_ID?.trim() ?? '';
  const botToken = /^\d+:[A-Za-z0-9_-]+$/.test(token) ? token : '';
  const botIds = new Set<string>();
  if (/^\d{5,16}$/.test(clientId)) botIds.add(clientId);
  if (botToken) botIds.add(botToken.slice(0, botToken.indexOf(':')));
  return { botToken, botIds: [...botIds] };
}

function pairs(params: URLSearchParams) {
  const entries: [string, string][] = [];
  const seen = new Set<string>();
  for (const [key, value] of params) {
    if (seen.has(key)) return null;
    seen.add(key);
    entries.push([key, value]);
  }
  entries.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
  return entries;
}

function checkString(entries: [string, string][]) {
  return entries.map(([key, value]) => key + '=' + value).join('\n');
}

function hmacMatches(entries: [string, string][], hash: string, botToken: string) {
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(checkString(entries)).digest();
  const received = Buffer.from(hash, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

function signatureMatches(entries: [string, string][], signature: string, botId: string) {
  let received: Buffer;
  try {
    received = Buffer.from(signature, 'base64url');
  } catch {
    return false;
  }
  if (received.length !== 64) return false;
  const message = Buffer.from(botId + ':WebAppData\n' + checkString(entries));
  return telegramKeys.some((key) => {
    try {
      return verify(null, message, key, received);
    } catch {
      return false;
    }
  });
}

function userFromField(raw: string): TelegramWebAppUser | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const user = parsed as Record<string, unknown>;
  if (user.is_bot === true) return null;
  if (typeof user.id !== 'number' || !Number.isSafeInteger(user.id) || user.id <= 0) return null;
  const first = typeof user.first_name === 'string' ? user.first_name.trim() : '';
  const last = typeof user.last_name === 'string' ? user.last_name.trim() : '';
  const username = typeof user.username === 'string' ? user.username.trim().replace(/^@/, '') : '';
  const name = [first, last].filter(Boolean).join(' ').slice(0, 100) || username.slice(0, 100) || 'Telegram';
  return { subject: String(user.id), name };
}

// id в initData — тот же числовой id, что sub в Telegram OIDC. Сессия ищется по паре telegram + id.
export function telegramWebAppUser(initData: string, now = Date.now()): TelegramWebAppUser | null {
  if (initData.length === 0 || initData.length > 8192) return null;
  const params = new URLSearchParams(initData);
  const parsed = pairs(params);
  if (!parsed) return null;
  const hash = params.get('hash');
  const signature = params.get('signature');
  const fields = parsed.filter(([key]) => key !== 'hash');
  const signed = fields.filter(([key]) => key !== 'signature');
  const { botToken, botIds } = configuredBots();
  const hmacOk = !!botToken && !!hash && /^[0-9a-f]{64}$/.test(hash) && hmacMatches(fields, hash, botToken);
  const signatureOk = !!signature && botIds.some((botId) => signatureMatches(signed, signature, botId));
  if (!hmacOk && !signatureOk) return null;
  const authDate = params.get('auth_date');
  if (!authDate || !/^\d{1,12}$/.test(authDate)) return null;
  const skew = Math.floor(now / 1000) - Number(authDate);
  if (skew > maxAgeSeconds || skew < -30) return null;
  const user = params.get('user');
  return user ? userFromField(user) : null;
}
