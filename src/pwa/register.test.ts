import { afterEach, describe, expect, it, vi } from 'vitest';

import { registerServiceWorker } from './register';

type Listener = (event: Event) => void;

function installServiceWorker(controller: ServiceWorker | null) {
  const listeners = new Map<string, Set<Listener>>();
  const registration = {
    update: vi.fn(() => Promise.resolve()),
    unregister: vi.fn(() => Promise.resolve(true)),
  };
  const container = {
    controller,
    register: vi.fn(() => Promise.resolve(registration)),
    getRegistrations: vi.fn(() => Promise.resolve(controller ? [registration] : [])),
    addEventListener(type: string, listener: Listener) {
      const set = listeners.get(type) ?? new Set<Listener>();
      set.add(listener);
      listeners.set(type, set);
    },
    dispatch(type: string) {
      for (const listener of listeners.get(type) ?? []) listener(new Event(type));
    },
  };
  vi.stubGlobal('navigator', { serviceWorker: container });
  return { container, registration };
}

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('registerServiceWorker', () => {
  it('в production сравнивает файл с установленным воркером', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.useFakeTimers();
    const { container, registration } = installServiceWorker(null);

    registerServiceWorker();
    await vi.waitFor(() => expect(registration.update).toHaveBeenCalledOnce());

    expect(container.register).toHaveBeenCalledWith('/sw.js', { scope: '/', updateViaCache: 'none' });

    document.dispatchEvent(new Event('visibilitychange'));
    expect(registration.update).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(60_000);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(registration.update).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(registration.update).toHaveBeenCalledTimes(3);
  });

  it('перезагружает страницу, когда новый воркер забирает уже открытую вкладку', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    const { container } = installServiceWorker({} as ServiceWorker);

    registerServiceWorker();
    container.dispatch('controllerchange');
    container.dispatch('controllerchange');

    expect(reload).toHaveBeenCalledOnce();
  });

  it('не перезагружает миниапп: новый адрес уже без initData', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const reload = vi.fn();
    vi.stubGlobal('location', { reload, hash: '' });
    sessionStorage.setItem('smo_telegram_webapp', '1');
    const { container } = installServiceWorker({} as ServiceWorker);

    registerServiceWorker();
    container.dispatch('controllerchange');

    expect(reload).not.toHaveBeenCalled();
  });

  it('в dev снимает закэшированную регистрацию и не регистрирует воркер заново', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    const { container, registration } = installServiceWorker({} as ServiceWorker);

    registerServiceWorker();
    await vi.waitFor(() => expect(registration.unregister).toHaveBeenCalledOnce());

    expect(container.register).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledOnce();
  });
});
