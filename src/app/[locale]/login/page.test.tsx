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

vi.mock('@/auth/RequireGuest', async () => {
  const actual = await vi.importActual('@/auth/RequireGuest');
  return { ...actual, openProfile };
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
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(Response.json({ user: null, providers: saved.providers }))),
  );
});

afterEach(() => {
  window.location.hash = '';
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
    expect(replace).not.toHaveBeenCalled();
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
