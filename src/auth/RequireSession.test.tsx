import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { indexedDbStore } from '@/shared/lib/local-state';
import { createMemoryStore } from '@/shared/lib/local-state/memory';

import { profileCookie, sessionKey, type Session } from './model';
import { guestExit, RequireSession } from './RequireSession';
import { SessionProvider, useSession } from './SessionProvider';
import messages from '../../messages/ru.json';

const replace = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  usePathname: () => '/ru/profile/sessions',
  useRouter: () => ({ replace, push: vi.fn(), prefetch: vi.fn() }),
  permanentRedirect: vi.fn(),
  redirect: vi.fn(),
}));

const saved: Session = { user: { id: 'alice', name: 'Local', provider: 'google' }, providers: ['google'] };

function Leave() {
  const { user, logout } = useSession();
  return <button onClick={logout}>{user?.name ?? 'guest'}</button>;
}

function renderGate() {
  return render(
    <NextIntlClientProvider locale="ru" messages={messages} timeZone="UTC">
      <SessionProvider>
        <RequireSession>
          <Leave />
        </RequireSession>
      </SessionProvider>
    </NextIntlClientProvider>,
  );
}

async function signedIn() {
  const store = createMemoryStore();
  vi.spyOn(indexedDbStore, 'read').mockImplementation(store.read);
  vi.spyOn(indexedDbStore, 'write').mockImplementation(store.write);
  await store.write(sessionKey, saved);
  document.cookie = profileCookie + '=alice; Path=/';
}

beforeEach(() => {
  replace.mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? Promise.resolve(new Response(null, { status: 204 }))
        : Promise.resolve(Response.json(saved)),
    ),
  );
});

afterEach(() => {
  document.cookie = profileCookie + '=; Max-Age=0; Path=/';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('RequireSession', () => {
  it('уводит гостя со страницы профиля на вход и не показывает её содержимое', async () => {
    renderGate();

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/ru/login'));
    expect(screen.queryByRole('button', { name: 'guest' })).toBeNull();
    expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'true');
  });

  it('оставляет вошедшего пользователя на странице', async () => {
    await signedIn();

    renderGate();

    expect(await screen.findByRole('button', { name: 'Local' })).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('не выгоняет вошедшего пользователя без сети', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await signedIn();

    renderGate();

    expect(await screen.findByRole('button', { name: 'Local' })).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('после выхода с закрытой страницы открывает вход', async () => {
    await signedIn();
    renderGate();

    fireEvent.click(await screen.findByRole('button', { name: 'Local' }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/ru/login'));
    expect(screen.queryByRole('button', { name: 'Local' })).toBeNull();
  });

  it('без сети открывает закэшированную страницу входа, а не клиентский переход', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    renderGate();

    await waitFor(() => expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'true'));
    expect(replace).not.toHaveBeenCalled();
    expect(guestExit(false, 'ru')).toEqual({ mode: 'document', href: '/ru/login' });
    expect(guestExit(false, 'en')).toEqual({ mode: 'document', href: '/en/login' });
    expect(guestExit(true, 'ru')).toEqual({ mode: 'client', href: '/login' });
  });
});
