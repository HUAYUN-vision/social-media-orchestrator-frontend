import type { NextRequest } from 'next/server';

import { requireActionCode } from '@/auth/server/action-code';
import { authenticated, failure, json } from '@/auth/server/http';
import { authorizeInstagram, forgetInstagram, instagramAccounts, instagramConfig } from '@/auth/server/instagram';
import { readJson } from '@/shared/lib/read-json.server';

export function GET(request: NextRequest) {
  const auth = authenticated(request);
  return auth
    ? json({ id: auth.id, configured: !!instagramConfig(), accounts: instagramAccounts(auth.id) })
    : failure('unauthorized');
}

export async function POST(request: NextRequest) {
  const auth = authenticated(request);
  if (!auth) return failure('unauthorized');
  const input = await readJson(request, 2048);
  if (!input || typeof input !== 'object' || !('id' in input) || input.id !== auth.id || !('action' in input))
    return failure('invalid');
  if (input.action === 'remove' && 'account' in input && typeof input.account === 'string') {
    const denied = requireActionCode(request, auth.id, 'socialAccounts');
    if (denied) return denied;
    forgetInstagram(auth.id, input.account);
    return json({ accounts: instagramAccounts(auth.id) });
  }
  const config = instagramConfig();
  if (!config || input.action !== 'connect' || !('locale' in input) || (input.locale !== 'ru' && input.locale !== 'en'))
    return failure('invalid');
  const denied = requireActionCode(request, auth.id, 'socialAccounts');
  if (denied) return denied;
  return json({ url: authorizeInstagram(auth.session, input.locale, auth.origin, config.id) });
}
