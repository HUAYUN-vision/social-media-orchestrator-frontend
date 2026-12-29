import { inTelegramMiniApp } from '@/auth/telegram-webapp';
import { reportError } from '@/shared/lib/report-error';

const UPDATE_INTERVAL_MS = 60 * 60 * 1000;
const UPDATE_THROTTLE_MS = 60_000;

// Повторный register() с тем же адресом не скачивает файл: спецификация
// возвращает уже установленную регистрацию. Сравнение байтов делает update().
// Браузер сам вызывает его при полной навигации и может пропустить проверку,
// а клиентский переход Next.js такой навигацией не является.
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;

  if (process.env.NODE_ENV !== 'production') {
    void navigator.serviceWorker
      .getRegistrations()
      .then(async (registrations) => {
        if (registrations.length === 0) return;
        await Promise.all(registrations.map((registration) => registration.unregister()));
        // Перезагрузка в миниаппе открывает адрес без #tgWebAppData, и кнопка уходит в OAuth.
        if (navigator.serviceWorker.controller && !inTelegramMiniApp()) window.location.reload();
      })
      .catch(() => undefined);
    return;
  }

  let reloading = false;
  if (navigator.serviceWorker.controller) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading || inTelegramMiniApp()) return;
      reloading = true;
      window.location.reload();
    });
  }

  void navigator.serviceWorker
    .register('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    })
    .then((registration) => {
      let lastCheck = 0;
      const checkForUpdate = () => {
        const now = Date.now();
        if (now - lastCheck < UPDATE_THROTTLE_MS) return;
        lastCheck = now;
        void registration.update().catch(() => undefined);
      };

      checkForUpdate();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkForUpdate();
      });
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) checkForUpdate();
      });
      window.setInterval(checkForUpdate, UPDATE_INTERVAL_MS);
    })
    .catch((error: unknown) => {
      reportError(error, {
        origin: 'catch',
        component: 'ServiceWorker',
        functionName: 'registerServiceWorker',
        input: { scope: '/' },
      });
    });
}
