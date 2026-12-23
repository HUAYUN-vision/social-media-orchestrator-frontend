'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { useLocalFirst, type UseLocalFirstOptions } from '@/shared/lib/local-state';

import { requestAccount } from './client';
import { accountKey, validAccount, type Account } from './model';

declare global {
  interface Window {
    smoAccount?: UseLocalFirstOptions<Account>['preload'];
  }
}

type AccountCache = {
  account?: Account;
  syncing: boolean;
  failed: boolean;
  refresh: () => void;
  save: (account: Account) => Promise<void>;
};

const idleKey = 'auth:account:idle';

const AccountContext = createContext<AccountCache | null>(null);

export function useAccount() {
  const state = useContext(AccountContext);
  if (!state) throw new Error('Missing AccountProvider');
  return state;
}

export function AccountProvider({
  userId,
  onUnauthorized,
  children,
}: {
  userId: string | null;
  onUnauthorized: () => void;
  children: ReactNode;
}) {
  const onUnauthorizedRef = useRef(onUnauthorized);
  const [preload] = useState(() => (typeof window === 'undefined' ? undefined : window.smoAccount));
  const key = userId ? accountKey(userId) : idleKey;
  const fetchAccount = useCallback(async () => {
    if (!userId) throw new Error('signed-out');
    if (!navigator.onLine) throw new Error('Offline');
    const result = await requestAccount('/auth/account');
    if (result.id === userId && validAccount(result.account)) return result.account;
    if (result.error === 'unauthorized') {
      onUnauthorizedRef.current();
      throw new Error('unauthorized');
    }
    throw new Error(result.error ?? 'failed');
  }, [userId]);
  const cache = useLocalFirst(key, fetchAccount);
  const reload = cache.refresh;

  useEffect(() => {
    onUnauthorizedRef.current = onUnauthorized;
  }, [onUnauthorized]);

  useEffect(() => {
    delete window.smoAccount;
  }, []);

  useEffect(() => {
    if (!userId) return;
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) reload();
    };
    window.addEventListener('online', reload);
    window.addEventListener('focus', reload);
    window.addEventListener('pageshow', onPageShow);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') reload();
    }, 60000);
    return () => {
      window.removeEventListener('online', reload);
      window.removeEventListener('focus', reload);
      window.removeEventListener('pageshow', onPageShow);
      window.clearInterval(timer);
    };
  }, [reload, userId]);

  const seeded =
    userId && preload?.key === key && validAccount(preload.record?.value) ? preload.record.value : undefined;
  const account = validAccount(cache.value) ? cache.value : seeded;
  const syncing = !!userId && cache.syncing;

  return (
    <AccountContext.Provider
      value={{
        account,
        syncing,
        failed: !!userId && !account && !!cache.error,
        refresh: reload,
        save: cache.save,
      }}
    >
      {children}
    </AccountContext.Provider>
  );
}
