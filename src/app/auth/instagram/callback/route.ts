import { NextResponse, type NextRequest } from 'next/server';

import { noStore } from '@/auth/server/config';
import { authenticated, failure } from '@/auth/server/http';
import { consumeInstagramState, connectInstagram } from '@/auth/server/instagram';

export async function GET(request: NextRequest) {
  const auth = authenticated(request);
  if (!auth) return failure('unauthorized');
  const params = request.nextUrl.searchParams;
  const locale = consumeInstagramState(auth.session, params.get('state') ?? '');
  const target = new URL('/' + (locale ?? 'ru') + '/profile/social', auth.origin);
  let result = 'failed';
  if (locale && params.get('error') === 'access_denied') result = 'cancelled';
  const code = params.get('code');
  if (locale && code && !params.has('error')) {
    try {
      await connectInstagram(auth.id, auth.origin, code);
      result = 'connected';
    } catch {
      /* Show a retry action without exposing provider responses. */
    }
  }
  target.searchParams.set('instagram', result);
  return NextResponse.redirect(target, { status: 303, headers: noStore });
}
