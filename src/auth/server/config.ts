import type { NextRequest } from 'next/server';

import type { Provider } from '../model';

export const noStore = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };

export function credentials(provider: Provider) {
  const [id, secret] =
    provider === 'google'
      ? [process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET]
      : [process.env.TELEGRAM_CLIENT_ID, process.env.TELEGRAM_CLIENT_SECRET];
  return id && secret ? { id, secret } : null;
}

// Нельзя строить redirect_uri из произвольного Host или X-Forwarded-Host.
export function siteOrigin(request: NextRequest) {
  const host = request.headers.get('host') ?? '';
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  const site = process.env.SITE_URL || (local ? 'http://' + host : '');
  if (!URL.canParse(site)) return null;
  const url = new URL(site);
  if (url.host !== host || !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) return null;
  return url.origin;
}

export function cookieOptions(origin: string, maxAge: number) {
  return { path: '/', httpOnly: true, sameSite: 'lax' as const, secure: origin.startsWith('https:'), maxAge };
}

export function cookieName(origin: string, kind: 'flow' | 'session' | 'challenge') {
  return (origin.startsWith('https:') ? '__Host-' : '') + 'smo_' + kind;
}
