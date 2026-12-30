import type { NextRequest } from 'next/server';

import { verifyLogin } from '@/auth/server/accounts';
import { cookieName, siteOrigin } from '@/auth/server/config';
import { deviceName, failure, json, setLoginCookies } from '@/auth/server/http';
import { readJson } from '@/shared/lib/read-json.server';

export async function POST(request: NextRequest) {
  const origin = siteOrigin(request);
  if (!origin || request.headers.get('origin') !== origin) return failure('unauthorized');
  const challenge = request.cookies.get(cookieName(origin, 'challenge'))?.value;
  if (!challenge) return failure('expired');
  const body = await readJson(request, 1024);
  if (!body || typeof body !== 'object' || !('code' in body) || typeof body.code !== 'string' || body.code.length > 16)
    return failure('invalid');
  const result = verifyLogin(challenge, body.code, deviceName(request));
  if ('error' in result) return failure(result.error);
  const response = json({ ok: true });
  setLoginCookies(request, response, origin, result);
  return response;
}
