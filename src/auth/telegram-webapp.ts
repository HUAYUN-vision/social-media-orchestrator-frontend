// Telegram кладёт initData в объект WebApp и в хеш #tgWebAppData. Снаружи миниаппа обоих нет.
const maxInitDataLength = 8192;
const storageKey = 'smo_telegram_init';

function usable(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxInitDataLength && value.includes('hash=');
}

function initDataFromHash() {
  const raw = location.hash.startsWith('#') ? location.hash.slice(1) : '';
  const query = raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : raw;
  if (!query.includes('=')) return '';
  const value = new URLSearchParams(query).get('tgWebAppData') ?? '';
  return usable(value) ? value : '';
}

function storedInitData() {
  try {
    const value = sessionStorage.getItem(storageKey);
    return usable(value) ? value : '';
  } catch {
    return '';
  }
}

export function readTelegramInitData() {
  const fromApp = window.Telegram?.WebApp?.initData;
  if (usable(fromApp)) return fromApp;
  return initDataFromHash() || storedInitData();
}

// Стартует на первой странице миниаппа. Переход «Войти» сбрасывает хеш, а initData остаётся на вкладку.
export const telegramInitBootstrap = `(() => {
  try {
    const fromApp = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData;
    const raw = location.hash.charAt(0) === '#' ? location.hash.slice(1) : '';
    const query = raw.indexOf('?') >= 0 ? raw.slice(raw.indexOf('?') + 1) : raw;
    const fromHash = query.indexOf('=') >= 0 ? new URLSearchParams(query).get('tgWebAppData') : '';
    const value = (typeof fromApp === 'string' && fromApp) || fromHash || '';
    if (value.length > 0 && value.length <= ${maxInitDataLength} && value.indexOf('hash=') >= 0) {
      sessionStorage.setItem('${storageKey}', value);
    }
  } catch (e) {}
})();`;

export function subscribeTelegramInitData(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

export type TelegramWebApp = {
  initData?: string;
  ready?: () => void;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}
