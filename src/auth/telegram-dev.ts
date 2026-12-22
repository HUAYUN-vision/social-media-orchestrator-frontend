export const localOrigin = 'http://localhost:3000';
export const telegramCallback = '/auth/callback/telegram';

export function telegramDevOrigin() {
  const configured = process.env.TELEGRAM_DEV_ORIGIN;
  if (!configured) return null;
  const url = new URL(configured);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('TELEGRAM_DEV_ORIGIN должен содержать HTTPS-адрес без пути и параметров');
  }
  return url.origin;
}
