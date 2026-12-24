'use client';

import { useSyncExternalStore } from 'react';

import { activeTheme, applyTheme, themeEvent, themeStorageKey, type Theme } from './theme';

function subscribe(onStoreChange: () => void) {
  const media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const onStorage = (event: StorageEvent) => {
    if (event.key === themeStorageKey) onStoreChange();
  };
  media?.addEventListener('change', onStoreChange);
  window.addEventListener(themeEvent, onStoreChange);
  window.addEventListener('storage', onStorage);
  return () => {
    media?.removeEventListener('change', onStoreChange);
    window.removeEventListener(themeEvent, onStoreChange);
    window.removeEventListener('storage', onStorage);
  };
}

function serverTheme(): Theme {
  return 'light';
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, activeTheme, serverTheme);
  return { theme, setTheme: applyTheme };
}
