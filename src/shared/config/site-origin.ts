const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * Откуда собирать абсолютный адрес картинки в карточке ссылки.
 * `SITE_URL` — явный origin, если он задан при запуске (не при сборке образа).
 * Иначе берём `Host`: nginx подставляет `$host` и затирает заголовок клиента.
 * `X-Forwarded-Host` не используем: nginx его не перезаписывает, клиент может подделать.
 */
export function resolveSiteOrigin(input: {
  siteUrl?: string | undefined;
  host?: string | null;
  forwardedProto?: string | null;
}): URL {
  const configured = originFromSiteUrl(input.siteUrl);
  if (configured) return configured;

  const host = input.host?.split(',')[0]?.trim() ?? '';
  const parsed = parseHost(host);
  if (!parsed) return new URL('http://localhost:3000');

  const proto = protocolFor(parsed.hostname, input.forwardedProto);
  return new URL(`${proto}://${parsed.host}`);
}

function originFromSiteUrl(raw: string | undefined): URL | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== '/' && url.pathname !== '') return null;
  return new URL(`${url.protocol}//${url.host}`);
}

function parseHost(host: string): URL | null {
  if (!host || host.length > 262 || /[\s/@\\?#]/.test(host)) return null;
  try {
    const probe = new URL(`http://${host}`);
    if (probe.username || probe.password || probe.search || probe.hash) return null;
    if (probe.pathname !== '/') return null;
    if (!probe.hostname) return null;
    return probe;
  } catch {
    return null;
  }
}

function protocolFor(hostname: string, forwardedProto: string | null | undefined): 'http' | 'https' {
  const forwarded = forwardedProto?.split(',')[0]?.trim().toLowerCase();
  if (forwarded === 'http' || forwarded === 'https') return forwarded;
  return LOOPBACK_HOSTS.has(hostname) ? 'http' : 'https';
}
