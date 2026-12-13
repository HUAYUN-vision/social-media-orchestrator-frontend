'use client';

import { Container } from '@/shared/ui/Container';

import styles from './ErrorScreen.module.css';

type ErrorScreenProps = {
  title: string;
  description?: string;
  descriptionLang?: string;
  reference?: string;
  retryLabel: string;
  onRetry: () => void;
};

// Клиентский: кнопка повтора — обработчик. Тексты передают снаружи, потому что global-error не может взять next-intl.
export function ErrorScreen({ title, description, descriptionLang, reference, retryLabel, onRetry }: ErrorScreenProps) {
  return (
    <main className={styles.main}>
      <Container className={styles.page}>
        <h1>{title}</h1>
        {description === undefined ? null : (
          <p className={styles.description} lang={descriptionLang}>
            {description}
          </p>
        )}
        {reference === undefined ? null : <p className={styles.reference}>{reference}</p>}
        <button type="button" className={styles.retry} onClick={onRetry}>
          {retryLabel}
        </button>
      </Container>
    </main>
  );
}
