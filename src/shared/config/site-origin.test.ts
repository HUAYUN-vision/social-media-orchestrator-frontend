import { describe, expect, it } from 'vitest';

import { resolveSiteOrigin } from './site-origin';

describe('resolveSiteOrigin', () => {
  it('берёт SITE_URL, если это http(s)-origin', () => {
    const origin = resolveSiteOrigin({
      siteUrl: 'https://app.example.com/',
      host: 'localhost:3000',
      forwardedProto: 'http',
    });

    expect(origin.origin).toBe('https://app.example.com');
  });

  it('игнорирует SITE_URL с путём, логином или чужой схемой', () => {
    expect(resolveSiteOrigin({ siteUrl: 'https://user:pass@app.example.com', host: 'app.example.com' }).origin).toBe(
      'https://app.example.com',
    );
    expect(resolveSiteOrigin({ siteUrl: 'https://app.example.com/ru', host: 'app.example.com' }).origin).toBe(
      'https://app.example.com',
    );
    expect(resolveSiteOrigin({ siteUrl: 'ftp://app.example.com', host: 'app.example.com' }).origin).toBe(
      'https://app.example.com',
    );
  });

  it('собирает https из Host и X-Forwarded-Proto', () => {
    const origin = resolveSiteOrigin({
      host: 'preview.example, ignored.example',
      forwardedProto: 'https, http',
    });

    expect(origin.origin).toBe('https://preview.example');
  });

  it('для localhost без прокси оставляет http', () => {
    expect(resolveSiteOrigin({ host: 'localhost:3000' }).origin).toBe('http://localhost:3000');
    expect(resolveSiteOrigin({ host: '127.0.0.1:3001' }).origin).toBe('http://127.0.0.1:3001');
  });

  it('для публичного хоста без протокола выбирает https', () => {
    expect(resolveSiteOrigin({ host: 'app.example.com' }).origin).toBe('https://app.example.com');
  });

  it('не подставляет в origin хост с путём или кавычками', () => {
    expect(resolveSiteOrigin({ host: 'evil.example/path' }).origin).toBe('http://localhost:3000');
    expect(resolveSiteOrigin({ host: '"><script>' }).origin).toBe('http://localhost:3000');
    expect(resolveSiteOrigin({ host: '' }).origin).toBe('http://localhost:3000');
  });
});
