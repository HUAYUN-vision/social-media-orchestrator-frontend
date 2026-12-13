import { describe, expect, it } from 'vitest';

import { resolveRequestLocale } from './request-locale';

describe('resolveRequestLocale', () => {
  it('берёт локаль по умолчанию, если в запросе нет известного языка', () => {
    expect(resolveRequestLocale({})).toBe('ru');
    expect(resolveRequestLocale({ acceptLanguage: 'de-DE,de;q=0.9' })).toBe('ru');
    expect(resolveRequestLocale({ acceptLanguage: '*' })).toBe('ru');
    expect(resolveRequestLocale({ cookieLocale: 'fr', acceptLanguage: 'de' })).toBe('ru');
  });

  it('предпочитает cookie NEXT_LOCALE, если язык есть в списке', () => {
    expect(resolveRequestLocale({ cookieLocale: 'en', acceptLanguage: 'ru' })).toBe('en');
    expect(resolveRequestLocale({ cookieLocale: 'ru', acceptLanguage: 'en' })).toBe('ru');
  });

  it('игнорирует cookie вне списка и читает Accept-Language', () => {
    expect(resolveRequestLocale({ cookieLocale: 'fr', acceptLanguage: 'en-US,en;q=0.8' })).toBe('en');
    expect(resolveRequestLocale({ acceptLanguage: 'ru-RU,ru;q=0.9,en;q=0.8' })).toBe('ru');
    expect(resolveRequestLocale({ acceptLanguage: 'de,en;q=0.5' })).toBe('en');
    expect(resolveRequestLocale({ acceptLanguage: 'en;q=0, ru;q=0.8' })).toBe('ru');
  });
});
