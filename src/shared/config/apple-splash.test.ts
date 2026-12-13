import { describe, expect, it } from 'vitest';

import { appleSplashLinks, appleTouchIconLinks, parseAppleStartupSize, parseAppleTouchIconSize } from './apple-splash';

describe('appleSplashLinks', () => {
  const links = appleSplashLinks();

  it('даёт портрет и ландшафт с пикселями CSS × ratio', () => {
    const portrait = links.find(
      (link) => link.media.includes('device-width: 390px') && link.media.includes('portrait'),
    );
    const landscape = links.find(
      (link) => link.media.includes('device-width: 844px') && link.media.includes('landscape'),
    );

    expect(portrait).toMatchObject({
      url: '/apple-startup/1170x2532',
      pixelWidth: 1170,
      pixelHeight: 2532,
    });
    expect(portrait?.media).toContain('-webkit-device-pixel-ratio: 3');
    expect(landscape).toMatchObject({ url: '/apple-startup/2532x1170', pixelWidth: 2532, pixelHeight: 1170 });
  });

  it('не повторяет media и покрывает iPhone и iPad', () => {
    const media = links.map((link) => link.media);
    expect(new Set(media).size).toBe(media.length);
    expect(media.some((item) => item.includes('device-width: 440px'))).toBe(true);
    expect(media.some((item) => item.includes('device-width: 1032px'))).toBe(true);
    expect(media.some((item) => item.includes('device-width: 744px'))).toBe(true);
  });
});

describe('parseAppleStartupSize', () => {
  it('принимает размер из списка и отклоняет остальное', () => {
    expect(parseAppleStartupSize('1170x2532')).toEqual({ width: 1170, height: 2532 });
    expect(parseAppleStartupSize('2532x1170')).toEqual({ width: 2532, height: 1170 });
    expect(parseAppleStartupSize('10x10')).toBeNull();
    expect(parseAppleStartupSize('1170x2532.png')).toBeNull();
  });
});

describe('apple touch icons', () => {
  it('перечисляет размеры iPhone и iPad', () => {
    expect(appleTouchIconLinks().map((icon) => icon.sizes)).toEqual([
      '60x60',
      '76x76',
      '120x120',
      '152x152',
      '167x167',
      '180x180',
    ]);
    expect(appleTouchIconLinks().find((icon) => icon.sizes === '180x180')?.url).toBe('/apple-icon');
    expect(parseAppleTouchIconSize('167')).toBe(167);
    expect(parseAppleTouchIconSize('180')).toBe(180);
    expect(parseAppleTouchIconSize('192')).toBeNull();
    expect(parseAppleTouchIconSize('167px')).toBeNull();
  });
});
