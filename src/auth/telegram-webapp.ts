// Telegram кладёт initData в объект WebApp и в хеш #tgWebAppData. Снаружи миниаппа обоих нет.
const maxInitDataLength = 8192;
const storageKey = 'smo_telegram_init';
const webAppFlag = 'smo_telegram_webapp';

function usable(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maxInitDataLength &&
    (value.includes('hash=') || value.includes('signature='))
  );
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

// Хеш есть только у первой загрузки. Редирект с `/` и обновление воркера его не повторяют.
export function inTelegramMiniApp() {
  const hash = typeof location.hash === 'string' ? location.hash : '';
  if (hash.includes('tgWebApp')) return true;
  if (window.Telegram?.WebApp || window.TelegramWebviewProxy) return true;
  try {
    return sessionStorage.getItem(webAppFlag) === '1' || storedInitData().length > 0;
  } catch {
    return false;
  }
}

export function openTelegramOAuth(url: string) {
  location.assign(url);
}

// Стартует до редиректа на язык и до перехода «Войти»: оба сбрасывают хеш, initData остаётся на вкладку.
export const telegramInitBootstrap = `(() => {
  try {
    const fromApp = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData;
    const raw = location.hash.charAt(0) === '#' ? location.hash.slice(1) : '';
    const query = raw.indexOf('?') >= 0 ? raw.slice(raw.indexOf('?') + 1) : raw;
    const fromHash = query.indexOf('=') >= 0 ? new URLSearchParams(query).get('tgWebAppData') : '';
    const value = (typeof fromApp === 'string' && fromApp) || fromHash || '';
    const launch = raw.indexOf('tgWebApp') >= 0 || (window.Telegram && window.Telegram.WebApp) || window.TelegramWebviewProxy;
    if (launch) sessionStorage.setItem('${webAppFlag}', '1');
    if (value.length > 0 && value.length <= ${maxInitDataLength} && (value.indexOf('hash=') >= 0 || value.indexOf('signature=') >= 0)) {
      sessionStorage.setItem('${storageKey}', value);
    } else if (/(^|&)tgWebApp(?:Platform|Version|Data)=/.test(query)) {
      sessionStorage.removeItem('${storageKey}');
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
    TelegramWebviewProxy?: unknown;
  }
}
