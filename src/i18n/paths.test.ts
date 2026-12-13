import { describe, expect, it } from 'vitest';

import { localizePath, splitLocale } from './paths';

describe('splitLocale', () => {
  it('читает префикс известной локали', () => {
    expect(splitLocale('/en/about')).toEqual({ locale: 'en', pathname: '/about' });
    expect(splitLocale('/ru/about')).toEqual({ locale: 'ru', pathname: '/about' });
    expect(splitLocale('/ru')).toEqual({ locale: 'ru', pathname: '/' });
  });

  it('относит путь без префикса к локали по умолчанию', () => {
    expect(splitLocale('/about')).toEqual({ locale: 'ru', pathname: '/about' });
  });
});

describe('localizePath', () => {
  it('добавляет префикс каждой локали', () => {
    expect(localizePath('/', 'ru')).toBe('/ru');
    expect(localizePath('/about', 'ru')).toBe('/ru/about');
    expect(localizePath('/', 'en')).toBe('/en');
    expect(localizePath('/about', 'en')).toBe('/en/about');
  });
});
