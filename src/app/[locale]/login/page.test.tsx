import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { profileCookie, sessionKey, type Session } from '@/auth/model';
import { SessionProvider } from '@/auth/SessionProvider';
import { indexedDbStore } from '@/shared/lib/local-state';
import { createMemoryStore } from '@/shared/lib/local-state/memory';

import LoginPage from './page';
import messages from '../../../../messages/ru.json';

const replace = vi.hoisted(() => vi.fn());
const openProfile = vi.hoisted(() => vi.fn());
const openTelegramOAuth = vi.hoisted(() => vi.fn());

vi.mock('@/auth/RequireGuest', async () => {
  const actual = await vi.importActual('@/auth/RequireGuest');
  return { ...actual, openProfile };
});

vi.mock('@/auth/telegram-webapp', async () => {
  const actual = await vi.importActual('@/auth/telegram-webapp');
  return { ...actual, openTelegramOAuth };
});

vi.mock('next/navigation', () => ({
  usePathname: () => '/ru/login',
  useRouter: () => ({ replace, push: vi.fn(), prefetch: vi.fn() }),
  permanentRedirect: vi.fn(),
  redirect: vi.fn(),
}));

const saved: Session = {
  user: { id: 'alice', name: 'Local', provider: 'google' },
  providers: ['google', 'telegram'],
};

function renderPage() {
  return render(
    <NextIntlClientProvider locale="ru" messages={messages} timeZone="UTC">
      <SessionProvider>
        <LoginPage />
      </SessionProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  replace.mockClear();
  openProfile.mockClear();
  openTelegramOAuth.mockClear();
  sessionStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(Response.json({ user: null, providers: saved.providers }))),
  );
});

afterEach(() => {
  window.location.hash = '';
  delete window.Telegram;
  document.cookie = profileCookie + '=; Max-Age=0; Path=/';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('LoginPage', () => {
  it('показывает гостю способы входа', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Вход или регистрация' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Продолжить с Google' })).toHaveAttribute(
      'href',
      '/auth/google/start?locale=ru',
    );
    const telegram = screen.getByRole('button', { name: 'Продолжить с Telegram' });
    await waitFor(() => expect(telegram).toBeEnabled());
    fireEvent.click(telegram);
    expect(openTelegramOAuth).toHaveBeenCalledWith('/auth/telegram/start?locale=ru');
    expect(replace).not.toHaveBeenCalled();
  });

  it('в миниаппе Telegram входит по initData и не открывает OAuth', async () => {
    const initData = 'user=%7B%22id%22%3A1%7D&auth_date=1&hash=abc';
    const ready = vi.fn();
    window.Telegram = { WebApp: { initData, ready } };
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve(
        Response.json(url === '/auth/telegram/webapp' ? { ok: true } : { user: null, providers: saved.providers }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Продолжить с Telegram' }));

    await waitFor(() => expect(openProfile).toHaveBeenCalledWith('ru'));
    expect(ready).toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Продолжить с Telegram' })).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      '/auth/telegram/webapp',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ initData }),
      }),
    );
    expect(openTelegramOAuth).not.toHaveBeenCalled();
  });

  it('в миниаппе без initData не открывает OAuth', async () => {
    sessionStorage.setItem('smo_telegram_webapp', '1');

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Продолжить с Telegram' }));

    expect(openTelegramOAuth).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent('Войти не удалось');
  });

  it('после initData просит код, если сервер включил второй фактор', async () => {
    window.Telegram = { WebApp: { initData: 'user=%7B%22id%22%3A1%7D&hash=abc' } };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          Response.json(
            url === '/auth/telegram/webapp' ? { verify: true } : { user: null, providers: saved.providers },
          ),
        ),
      ),
    );

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Продолжить с Telegram' }));

    expect(await screen.findByRole('heading', { name: 'Подтвердите вход' })).toBeInTheDocument();
    expect(openProfile).not.toHaveBeenCalled();
  });

  it('берёт initData из хеша миниаппа, а при отказе сервера остаётся на входе', async () => {
    const initData = 'user=%7B%22id%22%3A1%7D&auth_date=1&hash=abc';
    window.location.hash = '#tgWebAppData=' + encodeURIComponent(initData);
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          url === '/auth/telegram/webapp'
            ? Response.json({ error: 'failed' }, { status: 400 })
            : Response.json({ user: null, providers: saved.providers }),
        ),
      ),
    );

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Продолжить с Telegram' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Войти не удалось');
    expect(openProfile).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Продолжить с Telegram' })).toBeNull();
  });

  it('не показывает вход вошедшему пользователю', async () => {
    const store = createMemoryStore();
    vi.spyOn(indexedDbStore, 'read').mockImplementation(store.read);
    vi.spyOn(indexedDbStore, 'write').mockImplementation(store.write);
    await store.write(sessionKey, saved);
    document.cookie = profileCookie + '=alice; Path=/';
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json(saved))),
    );

    renderPage();

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/ru/profile'));
    expect(screen.queryByRole('heading', { name: 'Вход или регистрация' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Local' })).toBeNull();
  });

  it('оставляет гостя на вводе кода и не уводит на профиль', async () => {
    window.location.hash = '#verify';

    renderPage();

    expect(await screen.findByRole('heading', { name: 'Подтвердите вход' })).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('после подтверждения кода открывает профиль', async () => {
    window.location.hash = '#verify';
    renderPage();

    fireEvent.change(await screen.findByLabelText('Код из приложения'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }));

    await waitFor(() => expect(openProfile).toHaveBeenCalledWith('ru'));
  });
});
