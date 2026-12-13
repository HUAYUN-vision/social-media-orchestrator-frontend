import { routing, type Locale } from './routing';

/**
 * Язык для запроса без префикса в адресе.
 * Тот же порядок, что у proxy: cookie, затем Accept-Language, иначе defaultLocale.
 * Значение вне routing.locales не используется.
 */
export function resolveRequestLocale(input: { cookieLocale?: string | null; acceptLanguage?: string | null }): Locale {
  if (routing.localeDetection === false) return routing.defaultLocale;

  if (routing.localeCookie !== false && input.cookieLocale && isLocale(input.cookieLocale)) {
    return input.cookieLocale;
  }

  const fromHeader = matchAcceptLanguage(input.acceptLanguage);
  if (fromHeader) return fromHeader;

  return routing.defaultLocale;
}

function isLocale(value: string): value is Locale {
  return routing.locales.some((locale) => locale === value);
}

function matchAcceptLanguage(header: string | null | undefined): Locale | null {
  if (!header) return null;

  const ranges = header
    .split(',')
    .map((part, index) => parseLanguageRange(part, index))
    .filter((range) => range !== null)
    .sort((left, right) => right.quality - left.quality || left.index - right.index);

  for (const range of ranges) {
    const locale = matchLanguageTag(range.tag);
    if (locale) return locale;
  }

  return null;
}

function parseLanguageRange(part: string, index: number): { tag: string; quality: number; index: number } | null {
  const [tagPart, ...params] = part.trim().split(';');
  const tag = tagPart?.trim() ?? '';
  if (!tag || tag === '*') return null;

  let quality = 1;
  for (const param of params) {
    const [key, value] = param.trim().split('=');
    if (key !== 'q') continue;
    const parsed = Number(value);
    if (Number.isFinite(parsed)) quality = parsed;
  }

  if (quality <= 0) return null;
  return { tag, quality, index };
}

function matchLanguageTag(tag: string): Locale | null {
  const lower = tag.toLowerCase();
  const exact = routing.locales.find((locale) => locale.toLowerCase() === lower);
  if (exact) return exact;

  const primary = lower.split('-')[0];
  return routing.locales.find((locale) => locale.toLowerCase().split('-')[0] === primary) ?? null;
}
