import { afterEach, describe, expect, it } from 'vitest';

import { inTelegramMiniApp, readTelegramInitData, telegramInitBootstrap } from './telegram-webapp';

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
    expect(sessionStorage.getItem('smo_telegram_webapp')).toBeNull();
    expect(readTelegramInitData()).toBe('');
  });

  it('сбрасывает данные предыдущего пользователя при новом запуске с клавиатуры', () => {
    sessionStorage.setItem('smo_telegram_init', initData);
    window.location.hash = '#tgWebAppPlatform=ios&tgWebAppVersion=9.0';
    new Function(telegramInitBootstrap)();
    expect(readTelegramInitData()).toBe('');
    expect(inTelegramMiniApp()).toBe(true);
  });

  it('запоминает миниапп и initData с signature до смены адреса', () => {
    const signed = 'user=%7B%22id%22%3A1%7D&auth_date=1&signature=abc';
    window.location.hash = '#tgWebAppData=' + encodeURIComponent(signed) + '&tgWebAppPlatform=ios';
    new Function(telegramInitBootstrap)();
    window.location.hash = '';

    expect(sessionStorage.getItem('smo_telegram_webapp')).toBe('1');
    expect(inTelegramMiniApp()).toBe(true);
    expect(readTelegramInitData()).toBe(signed);
  });
});
