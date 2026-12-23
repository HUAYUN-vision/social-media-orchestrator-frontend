import { routing } from '@/i18n/routing';
import { registerServiceWorker } from '@/pwa/register';
import { reportError } from '@/shared/lib/report-error';

// При открытии HTML из кэша proxy не получает запрос и не обновляет язык для редиректа с /.
const locale = routing.locales.find((value) => value === document.documentElement.lang);
if (locale && !document.cookie.split('; ').includes('NEXT_LOCALE=' + locale)) {
  document.cookie = 'NEXT_LOCALE=' + locale + '; Path=/; SameSite=Lax';
}

registerServiceWorker();

window.addEventListener('error', (event) => {
  reportError(event.error ?? event.message, {
    origin: 'window',
    component: 'window',
    functionName: 'onerror',
  });
});

window.addEventListener('unhandledrejection', (event) => {
  reportError(event.reason, {
    origin: 'rejection',
    component: 'window',
    functionName: 'onunhandledrejection',
  });
});
