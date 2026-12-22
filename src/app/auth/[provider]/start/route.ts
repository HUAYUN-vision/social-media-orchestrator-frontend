import { NextResponse, type NextRequest } from 'next/server';

import { isProvider } from '@/auth/model';
import { cookieName, cookieOptions, credentials, noStore, siteOrigin } from '@/auth/server/config';
import { beginLogin } from '@/auth/server/oidc';
import { routing } from '@/i18n/routing';

export async function GET(request: NextRequest, context: RouteContext<'/auth/[provider]/start'>) {
  const { provider } = await context.params;
  const origin = siteOrigin(request);
  if (!origin || !isProvider(provider)) return new NextResponse(null, { status: 404, headers: noStore });
  const locale = routing.locales.find((l) => l === request.nextUrl.searchParams.get('locale')) ?? routing.defaultLocale;
  if (!credentials(provider)) {
    return NextResponse.redirect(new URL('/' + locale + '/login#failed', origin), { headers: noStore });
  }
  const { url, flow } = await beginLogin(origin, provider);
  const response = NextResponse.redirect(url, { headers: noStore });
  response.cookies.set(cookieName(origin, 'flow'), JSON.stringify({ ...flow, locale }), cookieOptions(origin, 600));
  return response;
}
