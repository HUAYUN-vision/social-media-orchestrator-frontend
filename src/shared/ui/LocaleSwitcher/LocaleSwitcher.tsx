import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import { routing, type Locale } from '@/i18n/routing';

import styles from './LocaleSwitcher.module.css';

export async function LocaleSwitcher() {
  const locale = await getLocale();
  const t = await getTranslations('LocaleSwitcher');

  return (
    <nav className={styles.nav} aria-label={t('label')}>
      {routing.locales.map((item) => (
        <Link
          key={item}
          href="/"
          locale={item}
          className={styles.link}
          aria-current={item === locale ? 'page' : undefined}
        >
          {t(item as Locale)}
        </Link>
      ))}
    </nav>
  );
}
