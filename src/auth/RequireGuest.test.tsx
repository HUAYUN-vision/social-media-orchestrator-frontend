import { render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { indexedDbStore } from '@/shared/lib/local-state';
import { createMemoryStore } from '@/shared/lib/local-state/memory';

import { profileCookie, sessionKey, type Session } from './model';
import { RequireGuest, signedInExit } from './RequireGuest';
import { SessionProvider } from './SessionProvider';
import messages from '../../messages/ru.json';

const replace = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  usePathname: () => '/ru/login',
  useRouter: () => ({ replace, push: vi.fn(), prefetch: vi.fn() }),
  permanentRedirect: vi.fn(),
  redirect: vi.fn(),
}));

const saved: Session = { user: { id: 'alice', name: 'Local', provider: 'google' }, providers: ['google'] };

function renderGate() {
  return render(
    <NextIntlClientProvider locale="ru" messages={messages} timeZone="UTC">
      <SessionProvider>
        <RequireGuest>
          <h1>Вход</h1>
        </RequireGuest>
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
    vi.fn(() => Promise.resolve(Response.json(saved))),
  );
});

afterEach(() => {
  document.cookie = profileCookie + '=; Max-Age=0; Path=/';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('RequireGuest', () => {
  it('оставляет гостя на странице входа', async () => {
    renderGate();

    expect(await screen.findByRole('heading', { name: 'Вход' })).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('уводит вошедшего пользователя на профиль и не показывает вход', async () => {
    await signedIn();

    renderGate();

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/ru/profile'));
    expect(screen.queryByRole('heading', { name: 'Вход' })).toBeNull();
    expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'true');
  });

  it('без сети открывает закэшированный профиль, а не клиентский переход', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await signedIn();

    renderGate();

    await waitFor(() => expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'true'));
    expect(replace).not.toHaveBeenCalled();
    expect(signedInExit(false, 'ru')).toEqual({ mode: 'document', href: '/ru/profile' });
    expect(signedInExit(false, 'en')).toEqual({ mode: 'document', href: '/en/profile' });
    expect(signedInExit(true, 'ru')).toEqual({ mode: 'client', href: '/profile' });
  });
});
