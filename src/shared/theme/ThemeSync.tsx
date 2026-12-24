'use client';

import { useLayoutEffect } from 'react';

import { paintTheme, storedTheme, themeStorageKey } from './theme';

// Скрипт в head ставит тему до отрисовки. Здесь она повторяется после гидратации и на других вкладках.
export function ThemeSync() {
  useLayoutEffect(() => {
    const apply = () => {
      const stored = storedTheme();
      if (stored) paintTheme(stored);
      else delete document.documentElement.dataset.theme;
    };
    apply();
    const onStorage = (event: StorageEvent) => {
      if (event.key === themeStorageKey) apply();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  return null;
}
