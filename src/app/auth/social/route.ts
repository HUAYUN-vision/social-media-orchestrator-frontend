import type { NextRequest } from 'next/server';
import { z } from 'zod';

import { requireActionCode } from '@/auth/server/action-code';
import { authenticated, failure, json } from '@/auth/server/http';
import { begin, cancel, password, remove, status, verifyCode } from '@/auth/server/social';
import { readJson } from '@/shared/lib/read-json.server';

const command = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['start', 'cancel']), id: z.string() }),
  z.object({
    action: z.literal('phone'),
    id: z.string(),
    phone: z
      .string()
      .max(40)
      .transform((v) => v.replace(/[ ()-]/g, ''))
      .pipe(z.string().regex(/^\+[1-9]\d{6,14}$/)),
  }),
  z.object({ action: z.literal('code'), id: z.string(), code: z.string().regex(/^\d{4,10}$/) }),
  z.object({ action: z.literal('remove'), id: z.string(), telegramId: z.string().regex(/^\d+$/) }),
  z.object({ action: z.literal('password'), id: z.string(), password: z.string().min(1).max(512) }),
]);
export function GET(request: NextRequest) {
  const auth = authenticated(request);
  return auth ? json(status(auth.id, auth.session)) : failure('unauthorized');
}
export async function POST(request: NextRequest) {
  const auth = authenticated(request);
  if (!auth) return failure('unauthorized');
  const { id, session } = auth;
  const input = command.safeParse(await readJson(request, 8192));
  if (!input.success || input.data.id !== id) return failure('invalid');
  const data = input.data;
  if (data.action === 'start' || data.action === 'phone' || data.action === 'remove') {
    const denied = requireActionCode(request, id, 'socialAccounts');
    if (denied) return denied;
  }
  if (data.action === 'start' && !begin(id, session)) return failure('limited');
  if (data.action === 'phone' && !begin(id, session, data.phone)) return failure('limited');
  if (data.action === 'code' && !verifyCode(session, data.code)) return failure('expired');
  if (data.action === 'cancel') cancel(session);
  if (data.action === 'password' && !password(session, data.password)) return failure('expired');
  if (data.action === 'remove' && !(await remove(id, data.telegramId))) return json({ error: 'logoutFailed' }, 502);
  return json(status(id, session));
}
