import { getTranslations } from 'next-intl/server';

import { Container } from '@/shared/ui/Container';

import styles from './page.module.css';

export default async function HomePage() {
  const t = await getTranslations('HomePage');

  return (
    <main className={styles.main}>
      <Container className={styles.page}>
        <h1>{t('title')}</h1>
        <p className={styles.description}>{t('description')}</p>
        <p className={styles.hint}>{t('replaceIcon')}</p>
      </Container>
    </main>
  );
}
