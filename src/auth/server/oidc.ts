import * as oidc from 'openid-client';

import type { Provider } from '../model';
import { localOrigin, telegramCallback, telegramDevOrigin } from '../telegram-dev';
import { credentials } from './config';

const servers = {
  google: {
    issuer: 'https://accounts.google.com',
    authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    token_endpoint: 'https://oauth2.googleapis.com/token',
    jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
  },
  telegram: {
    issuer: 'https://oauth.telegram.org',
    authorization_endpoint: 'https://oauth.telegram.org/auth',
    token_endpoint: 'https://oauth.telegram.org/token',
    jwks_uri: 'https://oauth.telegram.org/.well-known/jwks.json',
    id_token_signing_alg_values_supported: ['RS256', 'ES256', 'EdDSA'],
  },
};

// oauth4webapi в Basic кодирует «_» и «-» как %5F и %2D. Telegram сверяет секрет как есть
// и на настоящем code отвечает invalid_client. Тот же приём, что в pxbit: сырой base64(id:secret).
function telegramClientAuth(secret: string): oidc.ClientAuth {
  return (_server, client, _body, headers) => {
    headers.set('authorization', 'Basic ' + Buffer.from(client.client_id + ':' + secret).toString('base64'));
  };
}

function client(provider: Provider) {
  const keys = credentials(provider);
  if (!keys) throw new Error('Missing OIDC credentials');
  const config = new oidc.Configuration(
    servers[provider],
    keys.id,
    keys.secret,
    provider === 'telegram' ? telegramClientAuth(keys.secret) : oidc.ClientSecretPost(keys.secret),
  );
  oidc.enableNonRepudiationChecks(config);
  config.timeout = 10;
  // Ошибку обмена Telegram отдаёт как HTTP 200 с полем error. Библиотека ждёт access_token и теряет код ошибки.
  if (provider === 'telegram') config[oidc.customFetch] = telegramFetch;
  return config;
}

async function telegramFetch(
  url: string,
  options: Parameters<NonNullable<oidc.Configuration[typeof oidc.customFetch]>>[1],
) {
  const requestBody =
    options.body instanceof URLSearchParams || typeof options.body === 'string' ? options.body : undefined;
  const response = await fetch(url, {
    body: requestBody,
    headers: options.headers,
    method: options.method,
    redirect: options.redirect,
    signal: options.signal,
  });
  if (response.status !== 200 || !url.endsWith('/token')) return response;
  const body = await response
    .clone()
    .json()
    .catch(() => null);
  const error = tokenErrorCode(body);
  if (!error) return response;
  return Response.json({ error }, { status: 400 });
}

function tokenErrorCode(body: unknown) {
  if (typeof body !== 'object' || body === null || !('error' in body)) return undefined;
  const error = body.error;
  return typeof error === 'string' && /^[a-z0-9_]{1,64}$/.test(error) ? error : undefined;
}

function callback(origin: string, provider: Provider) {
  if (provider === 'google') return new URL('/auth/callback/google', origin);
  // При обмене кода Telegram требует тот же redirect_uri, что и при старте.
  const dev = process.env.NODE_ENV === 'development' && origin === localOrigin;
  return new URL(telegramCallback, (dev && telegramDevOrigin()) || origin);
}

// Страница oauth.telegram.org повторяет state и остальные параметры возврата.
// Разные значения оставляем: библиотека их отклонит. Одинаковые копии схлопываем.
function collapseRepeatedParams(search: string) {
  const params = new URLSearchParams(search);
  for (const name of new Set(params.keys())) {
    const values = params.getAll(name);
    const value = values[0];
    if (value === undefined || values.length < 2 || new Set(values).size > 1) continue;
    params.delete(name);
    params.set(name, value);
  }
  const query = params.toString();
  return query ? '?' + query : '';
}

export async function beginLogin(origin: string, provider: Provider, linking = false) {
  const flow = {
    provider,
    state: oidc.randomState(),
    verifier: oidc.randomPKCECodeVerifier(),
    nonce: provider === 'google' ? oidc.randomNonce() : undefined,
  };
  const url = oidc.buildAuthorizationUrl(client(provider), {
    redirect_uri: callback(origin, provider).href,
    scope: 'openid profile',
    ...(linking && provider === 'google' && { prompt: 'select_account' }),
    state: flow.state,
    code_challenge: await oidc.calculatePKCECodeChallenge(flow.verifier),
    code_challenge_method: 'S256',
    ...(flow.nonce && { nonce: flow.nonce }),
  });
  return { url, flow };
}

export async function finishLogin(
  origin: string,
  provider: Provider,
  search: string,
  flow: {
    verifier: string;
    state: string;
    nonce?: string;
  },
) {
  const url = callback(origin, provider);
  url.search = collapseRepeatedParams(search);
  const config = client(provider);
  let tokens;
  try {
    // Документация Telegram требует client_id в теле даже при Basic.
    tokens = await oidc.authorizationCodeGrant(
      config,
      url,
      {
        pkceCodeVerifier: flow.verifier,
        expectedState: flow.state,
        expectedNonce: flow.nonce,
        idTokenExpected: true,
      },
      provider === 'telegram' ? { client_id: credentials(provider)?.id ?? '' } : undefined,
    );
  } catch (error) {
    const code = tokenErrorCode(error);
    if (provider === 'telegram' && code) throw new Error('Telegram token endpoint returned ' + code);
    throw error;
  }
  const claims = tokens.claims();
  if (!claims?.sub) throw new Error('Missing subject');
  const name = [claims.name, claims.preferred_username, claims.given_name].find(
    (value): value is string => typeof value === 'string' && !!value.trim(),
  );
  // У Telegram sub — отдельный идентификатор на бота. Публичный id, тот же что в миниаппе, приходит в claim id.
  const telegramId = provider === 'telegram' ? publicTelegramId(claims.id) : undefined;
  return {
    subject: telegramId && telegramId !== claims.sub ? telegramId : claims.sub,
    ...(telegramId && telegramId !== claims.sub && { alias: claims.sub }),
    name: name?.trim().slice(0, 100) || (provider === 'google' ? 'Google' : 'Telegram'),
  };
}

function publicTelegramId(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === 'string' && /^[1-9]\d{0,15}$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed) && String(parsed) === value) return value;
  }
  return undefined;
}
