import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { indexedDbStore } from '@/shared/lib/local-state';
import { createMemoryStore } from '@/shared/lib/local-state/memory';

import { profileCookie, type Session } from './model';
import { SessionProvider, useSession } from './SessionProvider';

const key = 'auth:session:v1';
const saved: Session = { user: { id: 'alice', name: 'Local', provider: 'google' }, providers: ['google'] };

function Profile() {
  const { user, logout, failed } = useSession();
  return (
    <button onClick={logout}>
      {user?.name ?? 'Guest'}
      {failed && ' offline'}
    </button>
  );
}

function mount() {
  return render(
    <SessionProvider>
      <Profile />
    </SessionProvider>,
  );
}

beforeEach(async () => {
  const store = createMemoryStore();
  vi.spyOn(indexedDbStore, 'read').mockImplementation(store.read);
  vi.spyOn(indexedDbStore, 'write').mockImplementation(store.write);
  await store.write(key, saved);
  document.cookie = profileCookie + '=alice; Path=/';
});

afterEach(() => {
  document.cookie = profileCookie + '=; Max-Age=0; Path=/';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('SessionProvider', () => {
  it('показывает кеш до ответа и обновляет профиль сразу для всех потребителей', async () => {
    const remote = Promise.withResolvers<Response>();
    const fetch = vi.fn(() => remote.promise);
    vi.stubGlobal('fetch', fetch);
    render(
      <SessionProvider>
        <Profile />
        <Profile />
      </SessionProvider>,
    );
    expect(await screen.findAllByText('Local')).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(indexedDbStore.read).toHaveBeenCalledBefore(fetch);
    const fresh = { ...saved, user: { ...saved.user, name: 'Remote' } };
    remote.resolve(Response.json(fresh));
    expect(await screen.findAllByText('Remote')).toHaveLength(2);
    expect(await indexedDbStore.read(key)).toMatchObject({ value: fresh });
  });

  it('сохраняет профиль при сбое, затем удаляет его после подтверждённого истечения сессии', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(Response.json({ ...saved, user: null }));
    vi.stubGlobal('fetch', fetch);
    mount();
    await screen.findByText('Local offline');
    fireEvent(window, new Event('online'));
    await screen.findByText('Guest');
    expect(await indexedDbStore.read(key)).toMatchObject({ value: { user: null } });
  });

  it('не показывает кеш другого аккаунта без связи', async () => {
    document.cookie = profileCookie + '=bob; Path=/';
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    mount();
    await screen.findByText('Guest offline');
  });

  it('выходит локально, игнорирует запоздалый ответ и завершает сессию при подключении', async () => {
    const remote = Promise.withResolvers<Response>();
    const fetch = vi.fn().mockReturnValueOnce(remote.promise);
    vi.stubGlobal('fetch', fetch);
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    mount();
    const button = await screen.findByText('Local');
    online.mockReturnValue(false);
    fireEvent(window, new Event('offline'));
    fireEvent.click(button);
    await screen.findByText('Guest offline');
    await act(async () => remote.resolve(Response.json(saved)));
    expect(await indexedDbStore.read(key)).toMatchObject({ value: { user: null } });
    expect(fetch).toHaveBeenCalledTimes(1);
    online.mockReturnValue(true);
    fetch
      .mockImplementationOnce(async () => {
        document.cookie = profileCookie + '=; Max-Age=0; Path=/';
        return new Response(null, { status: 204 });
      })
      .mockResolvedValueOnce(Response.json({ ...saved, user: null }));
    fireEvent(window, new Event('online'));
    await waitFor(() =>
      expect(fetch).toHaveBeenNthCalledWith(2, '/auth/session', expect.objectContaining({ method: 'POST' })),
    );
    await screen.findByText('Guest');
  });

  it('загружает данные с сервера при запрете IndexedDB', async () => {
    vi.mocked(indexedDbStore.read).mockRejectedValue(new Error('blocked'));
    vi.mocked(indexedDbStore.write).mockRejectedValue(new Error('blocked'));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(saved)));
    mount();
    await screen.findByText('Local');
  });
});
