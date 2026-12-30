import type { NextRequest } from 'next/server';

import { signIn } from '@/auth/server/accounts';
import { cookieName, cookieOptions, siteOrigin } from '@/auth/server/config';
import { deviceName, failure, json, setLoginCookies } from '@/auth/server/http';
import { telegramWebAppUser } from '@/auth/server/telegram-webapp';
import { readJson } from '@/shared/lib/read-json.server';

export async function POST(request: NextRequest) {
  const origin = siteOrigin(request);
  if (!origin || request.headers.get('origin') !== origin) return failure('unauthorized');
  const body = await readJson(request, 64 * 1024);
  const initData = body && typeof body === 'object' && 'initData' in body ? body.initData : null;
  if (typeof initData !== 'string') return failure('failed');
  const user = telegramWebAppUser(initData);
  if (!user) return failure('invalid');
  const session = signIn('telegram', user.subject, user.name, deviceName(request));
  if ('challenge' in session) {
    const response = json({ verify: true });
    response.cookies.set(cookieName(origin, 'challenge'), session.challenge, cookieOptions(origin, 300));
    return response;
  }
  const response = json({ ok: true });
  setLoginCookies(request, response, origin, session);
  return response;
}
