import { routing } from '@/i18n/routing';
import { registerServiceWorker } from '@/pwa/register';

// При открытии HTML из кэша proxy не получает запрос и не обновляет язык для редиректа с /.
const locale = routing.locales.find((value) => value === document.documentElement.lang);
if (locale && !document.cookie.split('; ').includes('NEXT_LOCALE=' + locale)) {
  document.cookie = 'NEXT_LOCALE=' + locale + '; Path=/; SameSite=Lax';
}

registerServiceWorker();
