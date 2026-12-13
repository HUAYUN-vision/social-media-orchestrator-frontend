import { describe, expect, it } from 'vitest';

import { socialMetadata } from './social-metadata';

describe('socialMetadata', () => {
  it('даёт квадратный JPEG и карточку summary', () => {
    const meta = socialMetadata({
      origin: new URL('https://app.example.com'),
      locale: 'ru',
      title: 'Приложение',
      description: 'Описание',
      locales: ['ru', 'en'],
    });

    expect(meta.metadataBase instanceof URL ? meta.metadataBase.origin : meta.metadataBase).toBe(
      'https://app.example.com',
    );
    expect(meta.twitter && 'card' in meta.twitter ? meta.twitter.card : undefined).toBe('summary');
    expect(meta.openGraph?.locale).toBe('ru_RU');
    expect(meta.openGraph && 'alternateLocale' in meta.openGraph ? meta.openGraph.alternateLocale : []).toEqual([
      'en_US',
    ]);

    const image = meta.openGraph?.images && Array.isArray(meta.openGraph.images) ? meta.openGraph.images[0] : undefined;
    expect(image).toMatchObject({
      type: 'image/jpeg',
      width: 1200,
      height: 1200,
      alt: 'Приложение',
    });
    expect(image && typeof image === 'object' && 'url' in image ? image.url.toString() : '').toBe(
      'https://app.example.com/logo.jpg',
    );
    expect(image && typeof image === 'object' && 'secureUrl' in image ? image.secureUrl?.toString() : '').toBe(
      'https://app.example.com/logo.jpg',
    );
  });

  it('не ставит secureUrl на http', () => {
    const meta = socialMetadata({
      origin: new URL('http://localhost:3000'),
      locale: 'en',
      title: 'App',
      description: 'About',
      locales: ['ru', 'en'],
    });
    const image = meta.openGraph?.images && Array.isArray(meta.openGraph.images) ? meta.openGraph.images[0] : undefined;

    expect(meta.openGraph?.locale).toBe('en_US');
    expect(image && typeof image === 'object' && 'secureUrl' in image ? image.secureUrl : undefined).toBeUndefined();
  });
});
