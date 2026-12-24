export const themeStorageKey = 'smo-theme';
export const themeEvent = 'smo-theme';

type ThemeGuard = {
  observer: MutationObserver;
  paint: () => void;
  media: MediaQueryList | null;
};

declare global {
  interface Window {
    smoThemeGuard?: ThemeGuard;
  }
}

export const themeColors = {
  light: '#ffffff',
  dark: '#0a0a0a',
} as const;

export type Theme = keyof typeof themeColors;

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

export function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(themeStorageKey);
    return isTheme(value) ? value : null;
  } catch {
    return null;
  }
}

export function systemTheme(): Theme {
  if (typeof window.matchMedia !== 'function') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function activeTheme(): Theme {
  return storedTheme() ?? systemTheme();
}

function paintChrome(theme: Theme) {
  const color = themeColors[theme];
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (metas.length === 0) {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = color;
    meta.setAttribute('data-smo-theme', '');
    document.head.append(meta);
    return;
  }
  metas.forEach((meta) => {
    meta.content = color;
    meta.removeAttribute('media');
  });
}

export function paintTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  paintChrome(theme);
  window.dispatchEvent(new Event(themeEvent));
}

export function applyTheme(theme: Theme) {
  try {
    localStorage.setItem(themeStorageKey, theme);
  } catch {
    // Закрытое хранилище не должно мешать смене темы на этой вкладке.
  }
  paintTheme(theme);
}

// Метка не в viewport: Next снимает viewport, пока переход ждёт RSC, и iOS красит
// статус-бар белым, пока метка не вернётся. Эта метка живёт отдельно и ставится заново.
export const themeGuard = 'smoThemeGuard';

export const themeBootstrap = `(() => {
  const key = '${themeStorageKey}';
  const colors = { light: '${themeColors.light}', dark: '${themeColors.dark}' };
  const system = () => {
    try {
      return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  };
  const desired = () => {
    const explicit = document.documentElement.dataset.theme;
    if (explicit === 'light' || explicit === 'dark') return explicit;
    try {
      const stored = localStorage.getItem(key);
      if (stored === 'light' || stored === 'dark') return stored;
    } catch {}
    return system();
  };
  const paint = () => {
    const color = colors[desired()];
    let own = document.querySelector('meta[name="theme-color"][data-smo-theme]');
    if (!own) {
      own = document.createElement('meta');
      own.name = 'theme-color';
      own.setAttribute('data-smo-theme', '');
      own.content = color;
      document.head.prepend(own);
    } else {
      if (own.content !== color) own.content = color;
      if (own.hasAttribute('media')) own.removeAttribute('media');
    }
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      if (meta === own) return;
      if (meta.content !== color) meta.content = color;
      if (meta.hasAttribute('media')) meta.removeAttribute('media');
    });
  };
  try {
    const stored = localStorage.getItem(key);
    if (stored === 'light' || stored === 'dark') document.documentElement.dataset.theme = stored;
  } catch {}
  const previous = window.${themeGuard};
  if (previous) {
    previous.observer.disconnect();
    document.removeEventListener('DOMContentLoaded', previous.paint);
    if (previous.media) previous.media.removeEventListener('change', previous.paint);
  }
  paint();
  document.addEventListener('DOMContentLoaded', paint);
  const observer = new MutationObserver(paint);
  observer.observe(document.head, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['content', 'media'],
  });
  let media = null;
  try {
    media = matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', paint);
  } catch {}
  window.${themeGuard} = { observer, paint, media };
})();`;
