import { afterEach, describe, expect, it } from 'vitest';

import { applyTheme, themeBootstrap, themeColors, themeStorageKey } from './theme';

afterEach(() => {
  const guard = window.smoThemeGuard;
  if (guard) {
    guard.observer.disconnect();
    document.removeEventListener('DOMContentLoaded', guard.paint);
    guard.media?.removeEventListener('change', guard.paint);
    delete window.smoThemeGuard;
  }
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.remove());
});

function flushMutations() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('themeBootstrap', () => {
  it('ставит сохранённую тёмную тему и цвет панели браузера', () => {
    localStorage.setItem(themeStorageKey, 'dark');
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = themeColors.light;
    meta.media = '(prefers-color-scheme: light)';
    document.head.append(meta);

    new Function(themeBootstrap)();

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(meta.content).toBe(themeColors.dark);
    expect(meta.hasAttribute('media')).toBe(false);
  });

  it('докрашивает theme-color, если метка появилась после скрипта', () => {
    localStorage.setItem(themeStorageKey, 'light');
    new Function(themeBootstrap)();
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.setAttribute('media', '(prefers-color-scheme: dark)');
    meta.content = themeColors.dark;
    document.head.append(meta);

    document.dispatchEvent(new Event('DOMContentLoaded'));

    expect(meta.content).toBe(themeColors.light);
    expect(meta.hasAttribute('media')).toBe(false);
  });

  it('игнорирует неизвестное значение', () => {
    localStorage.setItem(themeStorageKey, 'blue');
    new Function(themeBootstrap)();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it('возвращает цвет панели, если переход убрал theme-color', async () => {
    localStorage.setItem(themeStorageKey, 'dark');
    new Function(themeBootstrap)();
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.remove());
    await flushMutations();

    const restored = document.querySelector('meta[name="theme-color"][data-smo-theme]');
    expect(restored).toHaveAttribute('content', themeColors.dark);

    const incoming = document.createElement('meta');
    incoming.name = 'theme-color';
    incoming.media = '(prefers-color-scheme: light)';
    incoming.content = themeColors.light;
    document.head.append(incoming);
    await flushMutations();

    expect(incoming).toHaveAttribute('content', themeColors.dark);
    expect(incoming.hasAttribute('media')).toBe(false);
    expect(restored).toHaveAttribute('content', themeColors.dark);
  });

  it('не откатывает выбранную тему обратно к сохранённой до переключения', () => {
    localStorage.setItem(themeStorageKey, 'dark');
    new Function(themeBootstrap)();
    applyTheme('light');

    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.querySelector('meta[name="theme-color"][data-smo-theme]')).toHaveAttribute(
      'content',
      themeColors.light,
    );
  });
});

describe('applyTheme', () => {
  it('запоминает выбор и не плодит метки theme-color', () => {
    applyTheme('dark');
    applyTheme('light');

    expect(localStorage.getItem(themeStorageKey)).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.querySelectorAll('meta[name="theme-color"]')).toHaveLength(1);
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute('content', themeColors.light);
  });
});
