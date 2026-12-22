import { NextResponse, userAgent, type NextRequest } from 'next/server';

import { profileCookie } from '../model';
import { activeSession, revoke, sessionSeconds } from './accounts';
import { cookieName, cookieOptions, noStore, siteOrigin } from './config';

export function deviceName(request: NextRequest) {
  const { browser, os, device } = userAgent(request);
  const platform = os.name === 'Mac OS' || device.model === 'Macintosh' ? 'Mac' : device.model || os.name;
  return [browser.name, platform].filter(Boolean).join(' · ') || null;
}

export function sessionCredentials(request: NextRequest, origin: string) {
  return {
    token: request.cookies.get(cookieName(origin, 'session'))?.value ?? '',
    id: request.cookies.get(profileCookie)?.value ?? '',
  };
}

export function authenticated(request: NextRequest) {
  const origin = siteOrigin(request);
  if (!origin || (request.method !== 'GET' && request.headers.get('origin') !== origin)) return null;
  const { token, id } = sessionCredentials(request, origin);
  const session = token && activeSession(token, id, () => deviceName(request));
  return session ? { origin, token, id, session } : null;
}

export function setLoginCookies(
  request: NextRequest,
  response: NextResponse,
  origin: string,
  session: { token: string; id: string },
) {
  const cookie = cookieName(origin, 'session');
  revoke(request.cookies.get(cookie)?.value);
  const options = cookieOptions(origin, sessionSeconds);
  response.cookies.set(cookie, session.token, options);
  response.cookies.set(profileCookie, session.id, { ...options, httpOnly: false });
  response.cookies.set(cookieName(origin, 'challenge'), '', cookieOptions(origin, 0));
}

export function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: noStore });
}

export function failure(error: string) {
  return json({ error }, error === 'unauthorized' ? 401 : error === 'limited' ? 429 : 400);
}
