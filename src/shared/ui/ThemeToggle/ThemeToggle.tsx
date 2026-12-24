'use client';

import { Moon } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { useTheme } from '@/shared/theme/use-theme';

import styles from './ThemeToggle.module.css';

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const t = useTranslations('Theme');
  const { theme, setTheme } = useTheme();
  const dark = theme === 'dark';

  return (
    <button
      type="button"
      role="switch"
      className={compact ? styles.compact : styles.row}
      aria-checked={dark}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      <Moon size={18} aria-hidden="true" />
      <span className={compact ? styles.sr : undefined}>{t('dark')}</span>
      <span className={styles.track} aria-hidden="true" />
    </button>
  );
}
