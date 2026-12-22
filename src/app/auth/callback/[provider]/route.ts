import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { isProvider } from '@/auth/model';
import { finishLink, signIn } from '@/auth/server/accounts';
import { cookieName, cookieOptions, noStore, siteOrigin } from '@/auth/server/config';
import { deviceName, sessionCredentials, setLoginCookies } from '@/auth/server/http';
import { finishLogin } from '@/auth/server/oidc';
import { routing, type Locale } from '@/i18n/routing';

const flowSchema = z.object({
  provider: z.string(),
  locale: z.enum(routing.locales),
  link: z.boolean().optional(),
  state: z.string().min(1),
  verifier: z.string().min(1),
  nonce: z.string().min(1).optional(),
});

export async function GET(request: NextRequest, context: RouteContext<'/auth/callback/[provider]'>) {
  const { provider } = await context.params;
  const origin = siteOrigin(request);
  if (!origin || !isProvider(provider)) return new NextResponse(null, { status: 404, headers: noStore });
  const flowCookie = cookieName(origin, 'flow');
  let destination = '/login';
  let locale: Locale = routing.defaultLocale;
  const redirect = (fragment: string) => {
    const response = NextResponse.redirect(new URL('/' + locale + destination + fragment, origin), {
      headers: noStore,
    });
    response.cookies.set(flowCookie, '', cookieOptions(origin, 0));
    return response;
  };

  try {
    const flow = flowSchema.parse(JSON.parse(request.cookies.get(flowCookie)?.value ?? 'null'));
    locale = flow.locale;
    if (flow.link) destination = '/profile/security';
    if (flow.provider !== provider || (provider === 'google' && !flow.nonce)) return redirect('#failed');
    const { subject, name } = await finishLogin(origin, provider, request.nextUrl.search, flow);
    if (flow.link) {
      const { token, id } = sessionCredentials(request, origin);
      return redirect('#' + finishLink(token, id, flow.state, provider, subject));
    }
    const session = signIn(provider, subject, name, deviceName(request));
    if ('challenge' in session) {
      const response = redirect('#verify');
      response.cookies.set(cookieName(origin, 'challenge'), session.challenge, cookieOptions(origin, 300));
      return response;
    }
    const response = redirect('');
    setLoginCookies(request, response, origin, session);
    return response;
  } catch {
    // Код, токены и тело ответа провайдера не должны попадать в логи или адрес страницы.
    return redirect('#failed');
  }
}
