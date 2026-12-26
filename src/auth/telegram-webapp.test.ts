import { afterEach, describe, expect, it } from 'vitest';

import { readTelegramInitData, telegramInitBootstrap } from './telegram-webapp';

const initData = 'user=%7B%22id%22%3A1%7D&auth_date=1&hash=abc';

afterEach(() => {
  window.location.hash = '';
  delete window.Telegram;
  sessionStorage.clear();
});

describe('readTelegramInitData', () => {
  it('читает initData из объекта миниаппа и из хеша', () => {
    window.Telegram = { WebApp: { initData } };
    expect(readTelegramInitData()).toBe(initData);

    delete window.Telegram;
    window.location.hash = '#tgWebAppData=' + encodeURIComponent(initData) + '&tgWebAppPlatform=ios';
    expect(readTelegramInitData()).toBe(initData);
  });

  it('сохраняет initData до перехода на вход и не принимает чужой хеш', () => {
    window.location.hash = '#tgWebAppData=' + encodeURIComponent(initData);
    new Function(telegramInitBootstrap)();
    window.location.hash = '';
    expect(readTelegramInitData()).toBe(initData);

    sessionStorage.clear();
    window.location.hash = '#failed';
    new Function(telegramInitBootstrap)();
    expect(sessionStorage.getItem('smo_telegram_init')).toBeNull();
    expect(readTelegramInitData()).toBe('');
  });
});
