import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { isProvider } from '@/auth/model';
import { finishLink, signIn } from '@/auth/server/accounts';
import { cookieName, cookieOptions, noStore, siteOrigin } from '@/auth/server/config';
import { deviceName, sessionCredentials, setLoginCookies } from '@/auth/server/http';
import { finishLogin } from '@/auth/server/oidc';
import { routing, type Locale } from '@/i18n/routing';
import { redactString } from '@/shared/lib/error-redact';
import { reportError } from '@/shared/lib/report-error';

function failureText(error: unknown) {
  const messages: string[] = [];
  let current = error;
  for (let depth = 0; depth < 3 && current instanceof Error; depth += 1) {
    messages.push(current.message);
    current = current.cause;
  }
  return redactString(messages.join(': ')).slice(0, 300) || 'auth callback failed';
}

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

  // Код из #tgAuthResult браузер серверу не передаёт. Страница читает фрагмент
  // и возвращается сюда уже с query. Cookie входа при этом не сбрасываем.
  if (
    provider === 'telegram' &&
    !request.nextUrl.searchParams.has('code') &&
    !request.nextUrl.searchParams.has('error')
  ) {
    return new NextResponse(
      '<!doctype html><meta charset="utf-8"><script>' +
        '(function(){var next=new URL(location.pathname,location.origin);' +
        'try{var raw=new URLSearchParams(location.hash.slice(1)).get("tgAuthResult");' +
        'if(raw){var body=raw.replace(/-/g,"+").replace(/_/g,"/");var pad=body.length%4;' +
        'if(pad)body+="====".slice(pad);var data=JSON.parse(atob(body));' +
        'if(data&&typeof data.code==="string"&&typeof data.state==="string"&&data.code.length<2048&&data.state.length<2048){' +
        'next.searchParams.set("code",data.code);next.searchParams.set("state",data.state);location.replace(next.href);return}}}' +
        'catch(e){}next.searchParams.set("error","access_denied");location.replace(next.href)})()' +
        '</script>',
      { headers: { ...noStore, 'content-type': 'text/html; charset=utf-8', 'referrer-policy': 'no-referrer' } },
    );
  }

  try {
    const flow = flowSchema.parse(JSON.parse(request.cookies.get(flowCookie)?.value ?? 'null'));
    locale = flow.locale;
    if (flow.link) destination = '/profile/security';
    if (flow.provider !== provider || (provider === 'google' && !flow.nonce)) return redirect('#failed');
    const { subject, name, alias } = await finishLogin(origin, provider, request.nextUrl.search, flow);
    if (flow.link) {
      const { token, id } = sessionCredentials(request, origin);
      return redirect('#' + finishLink(token, id, flow.state, provider, subject));
    }
    const session = signIn(provider, subject, name, deviceName(request), alias);
    if ('challenge' in session) {
      const response = redirect('#verify');
      response.cookies.set(cookieName(origin, 'challenge'), session.challenge, cookieOptions(origin, 300));
      return response;
    }
    // Успешный вход открывает профиль. Ошибка и запрос кода остаются на странице входа.
    destination = '/profile';
    const response = redirect('');
    setLoginCookies(request, response, origin, session);
    return response;
  } catch (error) {
    // В журнал попадает только текст сбоя. Код, токены и query в адресе туда не входят.
    reportError(new Error(failureText(error)), {
      component: 'AuthCallback',
      functionName: 'GET',
      method: 'GET',
      path: '/auth/callback/' + provider,
      routePath: '/auth/callback/[provider]',
      routeType: 'route',
    });
    return redirect('#failed');
  }
}
