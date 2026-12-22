import { NextResponse, type NextRequest } from 'next/server';

import { profileCookie, providers, signedOut, type Session } from '@/auth/model';
import { currentUser, revoke } from '@/auth/server/accounts';
import { cookieName, cookieOptions, credentials, noStore, siteOrigin } from '@/auth/server/config';

export function GET(request: NextRequest) {
  const origin = siteOrigin(request);
  const user = origin
    ? currentUser(request.cookies.get(cookieName(origin, 'session'))?.value, request.headers.get('x-avatar-version'))
    : null;
  return NextResponse.json<Session>(
    {
      user: user && user.id === request.cookies.get(profileCookie)?.value ? user : null,
      providers: origin ? providers.filter(credentials) : [],
    },
    { headers: noStore },
  );
}

// При выходе без сети браузер сразу скрывает профиль. Повторный POST после
// подключения не должен завершать новый вход, сделанный в другой вкладке.
export function POST(request: NextRequest) {
  const origin = siteOrigin(request);
  if (!origin || request.headers.get('origin') !== origin || request.cookies.get(profileCookie)?.value !== signedOut) {
    return new NextResponse(null, { status: 403, headers: noStore });
  }
  const cookie = cookieName(origin, 'session');
  revoke(request.cookies.get(cookie)?.value);
  const response = new NextResponse(null, { status: 204, headers: noStore });
  const options = cookieOptions(origin, 0);
  response.cookies.set(cookie, '', options);
  response.cookies.set(profileCookie, '', { ...options, httpOnly: false });
  return response;
}
