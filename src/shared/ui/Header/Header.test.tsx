import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { accountKey, profileCookie, sessionKey } from '@/auth/model';
import { sessionBootstrap, showInitialAccount } from '@/auth/session-bootstrap';
import { SessionProvider } from '@/auth/SessionProvider';
import { indexedDbStore, type StoredRecord } from '@/shared/lib/local-state';

import { Header } from './Header';
import messages from '../../../../messages/ru.json';

vi.mock('next/image', () => ({
  default: ({ src }: { src: string }) =>
    typeof src === 'string' && src.startsWith('data:') ? <span data-photo={src} /> : null,
}));
vi.mock('@/i18n/PageLink', () => ({ PageLink: 'a' }));
vi.mock('@/shared/ui/LocaleSwitcher', () => ({ LocaleSwitcher: () => null }));

const header = (
  <NextIntlClientProvider locale="ru" messages={messages} timeZone="UTC">
    <SessionProvider>
      <Header />
    </SessionProvider>
  </NextIntlClientProvider>
);

function startPage() {
  const reads = new Map<string, { result: StoredRecord<unknown> | null; onsuccess: (() => void) | null }>();
  const get = vi.fn((key: string) => {
    const entry = { result: null as StoredRecord<unknown> | null, onsuccess: null as (() => void) | null };
    reads.set(key, entry);
    return entry;
  });
  const request = {
    result: { transaction: () => ({ objectStore: () => ({ get }) }), close: vi.fn() },
    onsuccess: null as (() => void) | null,
  };
  vi.stubGlobal('indexedDB', { open: () => request });
  const read = vi.spyOn(indexedDbStore, 'read').mockResolvedValue(null);
  new Function(sessionBootstrap)();
  const container = document.body.appendChild(document.createElement('div'));
  container.innerHTML = renderToString(header);
  new Function(showInitialAccount)();
  return {
    container,
    read,
    async finishRead(photoData?: string) {
      request.onsuccess?.();
      const session = reads.get(sessionKey);
      const account = reads.get(accountKey('alice'));
      if (!session || !account) throw new Error('IndexedDB reads were not started');
      session.result = {
        value: {
          user: { id: 'alice', name: 'Алиса', provider: 'google', ...(photoData && { photo: 'v1', photoData }) },
          providers: ['google'],
        },
        updatedAt: 1,
      };
      session.onsuccess?.();
      account.onsuccess?.();
      await window.smoSession?.ready;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  delete window.smoSession;
  delete window.smoAccount;
  document.cookie = profileCookie + '=; Max-Age=0; Path=/';
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.remove());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Header', () => {
  it('показывает инициалы из IndexedDB до загрузки React и передаёт тот же снимок приложению', async () => {
    document.cookie = profileCookie + '=alice; Path=/';
    const fetch = vi.fn((_url: string) => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', fetch);

    const { container, read, finishRead } = startPage();
    const link = container.querySelector('a[href="/login"]');
    expect(link).not.toHaveTextContent('Войти');
    await finishRead();
    expect(link).toBeVisible();
    expect(link).toHaveTextContent('А');
    expect(fetch).not.toHaveBeenCalled();

    render(header, { container, hydrate: true });
    const button = screen.getByRole('button', { name: /Алиса/ });
    expect(screen.queryByRole('switch', { name: 'Тёмная тема' })).toBeNull();
    fireEvent.click(button);
    const menu = screen.getByRole('navigation', { name: 'Мой аккаунт' });
    expect(menu).toContainElement(screen.getByRole('switch', { name: 'Тёмная тема' }));
    expect(screen.getByRole('link', { name: 'Безопасность' })).toHaveAttribute('href', '/profile/security');
    expect(screen.getByRole('link', { name: 'Сессии' })).toHaveAttribute('href', '/profile/sessions');
    expect(screen.getByRole('button', { name: 'Выйти из профиля' })).toBeVisible();
    expect(screen.getByRole('progressbar', { name: 'Обновление данных' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(button).toHaveFocus();
    expect(screen.queryByRole('navigation')).toBeNull();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(fetch.mock.calls.map((call) => call[0])).toEqual(['/auth/session', '/auth/account']);
    expect(read).not.toHaveBeenCalledWith(sessionKey);
  });

  it('показывает кешированное фото до гидратации и сохраняет его после проверки сессии', async () => {
    document.cookie = profileCookie + '=alice; Path=/';
    const photoData = 'data:image/webp;base64,UklGRg==';
    const remote = { user: { id: 'alice', name: 'Алиса', provider: 'google', photo: 'v1' }, providers: ['google'] };
    const fetch = vi.fn((url: string) =>
      Promise.resolve(
        Response.json(
          url === '/auth/account'
            ? { id: 'alice', account: { linked: ['google'], protected: false, sessions: [] } }
            : remote,
        ),
      ),
    );
    vi.stubGlobal('fetch', fetch);
    const write = vi.spyOn(indexedDbStore, 'write').mockImplementation(async (_, value) => ({ value, updatedAt: 2 }));
    const { container, finishRead } = startPage();
    await finishRead(photoData);
    const initial = container.querySelector<HTMLElement>('#initial-account')!;
    expect(initial.style.backgroundImage).toContain(photoData);
    expect(initial).toBeEmptyDOMElement();
    expect(fetch).not.toHaveBeenCalled();
    render(header, { container, hydrate: true });
    const button = screen.getByRole('button', { name: /Алиса/ });
    expect(button.firstElementChild?.firstElementChild).toHaveAttribute('data-photo', photoData);
    await waitFor(() =>
      expect(write).toHaveBeenCalledWith(sessionKey, { ...remote, user: { ...remote.user, photoData } }),
    );
    expect(fetch).toHaveBeenCalledWith(
      '/auth/session',
      expect.objectContaining({ headers: { 'x-avatar-version': 'v1' } }),
    );
    expect(button.querySelector('[data-photo]')).toHaveAttribute('data-photo', photoData);
    await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
  });

  it('не показывает прошлый профиль, если cookie изменилась во время чтения', async () => {
    document.cookie = profileCookie + '=alice; Path=/';
    const { container, finishRead } = startPage();
    document.cookie = profileCookie + '=bob; Path=/';
    await finishRead('data:image/webp;base64,UklGRg==');
    expect(container.querySelector('[data-avatar]')).toBeNull();
    expect(container).not.toHaveTextContent('Алиса');
    expect(container).not.toHaveTextContent('Войти');
    container.remove();
  });

  it('при медленной IndexedDB открывает страницу и дожидается начатого чтения перед запросом', async () => {
    vi.useFakeTimers();
    document.cookie = profileCookie + '=alice; Path=/';
    const fetch = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', fetch);
    const { container, finishRead } = startPage();
    render(header, { container, hydrate: true });
    expect(container).not.toBeVisible();
    await vi.advanceTimersByTimeAsync(200);
    expect(container).toBeVisible();
    expect(container).not.toHaveTextContent('Войти');
    expect(fetch).not.toHaveBeenCalled();
    await act(finishRead);
    expect(screen.getByRole('button', { name: /Алиса/ })).toHaveTextContent('А');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('с cookie и пустым кешем ждёт проверки сессии, прежде чем показать вход', async () => {
    document.cookie = profileCookie + '=alice; Path=/';
    vi.spyOn(indexedDbStore, 'read').mockResolvedValue(null);
    const remote = Promise.withResolvers<Response>();
    const fetch = vi.fn(() => remote.promise);
    vi.stubGlobal('fetch', fetch);
    render(header);
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    expect(screen.queryByText('Войти')).toBeNull();
    expect(screen.getByRole('progressbar', { name: 'Обновление данных' })).toBeInTheDocument();
    remote.resolve(Response.json({ user: null, providers: [] }));
    expect(await screen.findByRole('link', { name: 'Войти' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
  });

  it('без cookie показывает вход, не дожидаясь сети', () => {
    vi.spyOn(indexedDbStore, 'read').mockResolvedValue(null);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    render(header);
    expect(screen.getByRole('link', { name: 'Войти' })).toBeInTheDocument();
  });

  it('переключает светлую и тёмную тему тумблером', () => {
    vi.spyOn(indexedDbStore, 'read').mockResolvedValue(null);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    render(header);
    const theme = screen.getByRole('switch', { name: 'Тёмная тема' });
    expect(theme).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(theme);
    expect(theme).toHaveAttribute('aria-checked', 'true');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('smo-theme')).toBe('dark');
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute('content', '#0a0a0a');

    fireEvent.click(theme);
    expect(theme).toHaveAttribute('aria-checked', 'false');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('smo-theme')).toBe('light');
  });
});
