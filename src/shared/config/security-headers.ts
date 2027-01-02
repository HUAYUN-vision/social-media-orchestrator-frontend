export type SecurityHeader = {
  key: string;
  value: string;
};

/**
 * Заголовки ответа для всех маршрутов.
 *
 * Nonce не используем: он требует динамический рендер на каждый запрос и
 * несовместим с cacheComponents. Inline-скрипты Next.js разрешены через
 * 'unsafe-inline', обработчики в атрибутах запрещены отдельно.
 *
 * upgrade-insecure-requests нет: своих http-ресурсов сайт не грузит, а на
 * `next start` по http://localhost директива ломает скрипты и service worker.
 * HSTS браузер применяет только к HTTPS-ответам. includeSubDomains нет, чтобы
 * шаблон не переводил чужие поддомены на HTTPS.
 */
export function securityHeaders(options: { dev: boolean }): SecurityHeader[] {
  const scriptSrc = ["'self'", "'unsafe-inline'"];
  if (options.dev) scriptSrc.push("'unsafe-eval'");

  const policy = [
    "default-src 'self'",
    `script-src ${scriptSrc.join(' ')}`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
  ].join('; ');

  return [
    { key: 'Content-Security-Policy', value: policy },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    },
    { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
  ];
}
