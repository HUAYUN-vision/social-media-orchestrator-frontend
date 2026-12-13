import { routing, type Locale } from './routing';

// Работа с путями без хуков: там, где useRouter недоступен.
// Канонический адрес всегда с префиксом. Путь без него — ещё не локаль, его уводит proxy.

/** "/en/deals" → { locale: "en", pathname: "/deals" }. Без префикса остаётся локаль по умолчанию. */
export function splitLocale(pathname: string): { locale: Locale; pathname: string } {
  const [, first, ...rest] = pathname.split('/');
  const locale = routing.locales.find((candidate) => candidate === first);
  if (!locale) return { locale: routing.defaultLocale, pathname };
  return { locale, pathname: `/${rest.join('/')}` };
}

/** Обратное к splitLocale. Префикс есть у каждой локали, включая ru. */
export function localizePath(pathname: string, locale: Locale): string {
  if (pathname === '/') return `/${locale}`;
  return `/${locale}${pathname}`;
}
