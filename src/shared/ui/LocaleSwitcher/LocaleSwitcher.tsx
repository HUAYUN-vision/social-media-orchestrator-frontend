'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef } from 'react';

import { usePathname } from '@/i18n/navigation';
import { PageLink } from '@/i18n/PageLink';
import { routing, type Locale } from '@/i18n/routing';

import styles from './LocaleSwitcher.module.css';

const FLAGS: Record<Locale, string> = {
  ru: '🇷🇺',
  en: '🇬🇧',
};

function isLocale(value: string): value is Locale {
  return routing.locales.some((locale) => locale === value);
}

export function LocaleSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const t = useTranslations('LocaleSwitcher');
  const current = isLocale(locale) ? locale : routing.defaultLocale;
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLInputElement>(null);
  const toggleId = useId();
  const menuId = useId();

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const close = () => {
      if (toggleRef.current) toggleRef.current.checked = false;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!root.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <div ref={rootRef} className={styles.root}>
      <input
        ref={toggleRef}
        id={toggleId}
        className={styles.toggle}
        type="checkbox"
        aria-controls={menuId}
        aria-label={t('current', { language: t(current) })}
      />
      <label htmlFor={toggleId} className={styles.trigger}>
        <span className={styles.flag} aria-hidden="true">
          {FLAGS[current]}
        </span>
        {t(current)}
      </label>
      <ul id={menuId} className={styles.menu} aria-label={t('label')}>
        {routing.locales.map((item) => (
          <li key={item}>
            <PageLink
              href={pathname || '/'}
              locale={item}
              className={item === current ? `${styles.option} ${styles.optionCurrent}` : styles.option}
              aria-current={item === current ? 'true' : undefined}
              onClick={() => {
                if (toggleRef.current) toggleRef.current.checked = false;
              }}
            >
              <span className={styles.flag} aria-hidden="true">
                {FLAGS[item]}
              </span>
              {t(item)}
            </PageLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
