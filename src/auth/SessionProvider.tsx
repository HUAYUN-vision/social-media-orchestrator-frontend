'use client';

import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from 'react';

import { useOnline } from '@/pwa/use-online';
import { useLocalFirst, type UseLocalFirstOptions } from '@/shared/lib/local-state';

import { AccountProvider } from './account-cache';
import { isProvider, photoDataPattern, profileCookie, sessionKey, signedOut, type Session, type User } from './model';

declare global {
  interface Window {
    smoSession?: UseLocalFirstOptions<Session>['preload'];
  }
}

const change = 'smo-session-change';

function profileId() {
  const prefix = profileCookie + '=';
  const id = document.cookie
    .split('; ')
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
  // undefined зарезервирован для серверного снимка, где cookie ещё неизвестна.
  return id || null;
}

function subscribe(listener: () => void) {
  const events = ['online', 'pageshow', 'focus', change];
  for (const event of events) window.addEventListener(event, listener);
  return () => {
    for (const event of events) window.removeEventListener(event, listener);
  };
}

function validSession(data: Session | undefined): data is Session {
  return (
    !!data &&
    Array.isArray(data.providers) &&
    data.providers.every(isProvider) &&
    (data.user === null ||
      (typeof data.user?.id === 'string' &&
        typeof data.user.name === 'string' &&
        isProvider(data.user.provider) &&
        (data.user.photoData === undefined ||
          (typeof data.user.photoData === 'string' && photoDataPattern.test(data.user.photoData)))))
  );
}

async function fetchSession(local?: Session): Promise<Session> {
  const url = '/auth/session';
  if (!navigator.onLine) throw new Error('Offline');
  if (profileId() === signedOut) {
    const response = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('Sign out failed');
    window.dispatchEvent(new Event(change));
  }
  const cached = validSession(local) && local.user?.id === profileId() ? local.user : null;
  const version =
    cached?.photoData && cached.photo && /^[a-zA-Z0-9-]{1,64}$/.test(cached.photo) ? cached.photo : undefined;
  const response = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
    headers: version ? { 'x-avatar-version': version } : undefined,
  });
  if (!response.ok) throw new Error('Session unavailable');
  const data: Session = await response.json();
  if (!validSession(data)) throw new Error('Invalid session');
  if (version && cached && data.user?.id === cached.id && data.user.photo === version) {
    data.user.photoData = cached.photoData;
  }
  window.dispatchEvent(new Event(change));
  return data;
}

type SessionState = {
  user: User | null;
  restoring: boolean;
  providers: Session['providers'] | undefined;
  offline: boolean;
  failed: boolean;
  syncing: boolean;
  signingOut: boolean;
  refresh: () => void;
  logout: () => void;
  updateUser: (user: User) => Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

export function useSession() {
  const state = useContext(SessionContext);
  if (!state) throw new Error('Missing SessionProvider');
  return state;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const { value, pending, error, save, refresh, syncing } = useLocalFirst(sessionKey, fetchSession, {
    preload: typeof window === 'undefined' ? undefined : window.smoSession,
  });
  const online = useOnline();
  const id = useSyncExternalStore(subscribe, profileId, () => undefined);
  const session = validSession(value) ? value : undefined;
  const user = session?.user && session.user.id === id ? session.user : null;
  const restoring = id === undefined || (id !== null && id !== signedOut && pending && !user);

  useEffect(() => {
    delete window.smoSession;
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === change) {
        window.dispatchEvent(new Event(change));
        refresh();
      }
    };
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('storage', onStorage);
    };
  }, [refresh]);

  // Активная вкладка узнаёт об отзыве сессии с другого устройства и без смены фокуса.
  useEffect(() => {
    if (!user || !online) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 60000);
    return () => window.clearInterval(timer);
  }, [online, refresh, user]);

  async function updateUser(updated: User) {
    if (profileId() !== updated.id || !session) return;
    await save({ ...session, user: updated }).catch(refresh);
  }

  async function logout() {
    document.cookie =
      profileCookie +
      '=' +
      signedOut +
      '; Path=/; Max-Age=2592000; SameSite=Lax' +
      (location.protocol === 'https:' ? '; Secure' : '');
    window.dispatchEvent(new Event(change));
    await save({ user: null, providers: session?.providers ?? [] }).catch(() => undefined);
    try {
      localStorage.setItem(change, String(Date.now()));
    } catch {
      // При запрете хранилища другие вкладки перепроверят сессию в фокусе.
    }
    refresh();
  }

  return (
    <SessionContext.Provider
      value={{
        user,
        restoring,
        providers: session?.providers,
        offline: !online,
        failed: !!error,
        syncing,
        signingOut: id === signedOut,
        logout,
        updateUser,
        refresh,
      }}
    >
      <AccountProvider userId={user?.id ?? null} onUnauthorized={refresh}>
        {children}
      </AccountProvider>
    </SessionContext.Provider>
  );
}
