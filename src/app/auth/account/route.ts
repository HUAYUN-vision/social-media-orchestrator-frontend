import type { NextRequest } from 'next/server';
import QRCode from 'qrcode';
import { z } from 'zod';

import { providers } from '@/auth/model';
import { account, activeSession } from '@/auth/server/accounts';
import { cookieName, cookieOptions, credentials } from '@/auth/server/config';
import { db, transaction } from '@/auth/server/database';
import { checkCode, enableFactor, hasFactor, prepareFactor } from '@/auth/server/factors';
import { authenticated, failure, json } from '@/auth/server/http';
import { beginLogin } from '@/auth/server/oidc';
import { routing } from '@/i18n/routing';

const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('setup') }),
  z.object({ action: z.literal('enable') }),
  z.object({ action: z.literal('disable') }),
  z.object({ action: z.literal('revoke'), target: z.string().length(32) }),
  z.object({ action: z.literal('link'), provider: z.enum(providers), locale: z.enum(routing.locales) }),
]);
const payload = z.object({ id: z.string(), code: z.string().max(16).default(''), command: actionSchema });

export function GET(request: NextRequest) {
  const auth = authenticated(request);
  if (!auth) return failure('unauthorized');
  return json({ id: auth.id, account: account(auth.id, auth.session) });
}

export async function POST(request: NextRequest) {
  const auth = authenticated(request);
  if (!auth) return failure('unauthorized');
  const input = payload.safeParse(await request.json().catch(() => null));
  if (!input.success || input.data.id !== auth.id) return failure('unauthorized');
  const { id, code, command } = input.data;
  const { session, origin, token } = auth;
  const login =
    command.action === 'link' && credentials(command.provider)
      ? await beginLogin(origin, command.provider, true)
      : null;

  const result = transaction(() => {
    if (activeSession(token, id) !== session) return failure('unauthorized');
    if (command.action === 'setup') {
      return prepareFactor(id, session) ?? failure('expired');
    }
    const error = checkCode(id, code, {
      setup: command.action === 'enable' ? session : undefined,
      recovery: command.action === 'disable',
    });
    if (error) return failure(error);
    switch (command.action) {
      case 'enable': {
        const codes = enableFactor(id);
        return json({ codes, account: account(id, session) });
      }
      case 'disable':
        if (!hasFactor(id)) return failure('expired');
        db().prepare('DELETE FROM factors WHERE user_id = ?').run(id);
        break;
      case 'revoke':
        db().prepare('DELETE FROM sessions WHERE user_id = ? AND id = ?').run(id, command.target);
        if (command.target === session) return json({ signedOut: true });
        break;
      case 'link': {
        if (!login || account(id, session).linked.includes(command.provider)) return failure('conflict');
        db().prepare('DELETE FROM links WHERE expires <= ? OR session_id = ?').run(Date.now(), session);
        db()
          .prepare('INSERT INTO links VALUES (?, ?, ?, ?)')
          .run(login.flow.state, session, command.provider, Date.now() + 600000);
        const response = json({ url: login.url.href });
        response.cookies.set(
          cookieName(origin, 'flow'),
          JSON.stringify({ ...login.flow, locale: command.locale, link: true }),
          cookieOptions(origin, 600),
        );
        return response;
      }
    }
    return json({ account: account(id, session) });
  });
  if ('uri' in result) {
    const qr = await QRCode.toDataURL(result.uri, { margin: 4, width: 256 });
    return json({ setup: { qr, secret: result.secret } });
  }
  return result;
}
