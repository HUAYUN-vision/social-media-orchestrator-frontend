'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState, useSyncExternalStore } from 'react';

import { requestAccount, type AccountError } from '@/auth/client';
import { CodeField } from '@/auth/CodeField';
import { providers } from '@/auth/model';
import { ProviderIcon } from '@/auth/ProviderIcon';
import { openProfile, RequireGuest } from '@/auth/RequireGuest';
import { useSession } from '@/auth/SessionProvider';

import styles from './page.module.css';

function onHashChange(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

export default function LoginPage() {
  return (
    <RequireGuest pending={<main className={styles.main} aria-busy="true" />}>
      <LoginForm />
    </RequireGuest>
  );
}

function LoginForm() {
  const t = useTranslations('AuthPage');
  const locale = useLocale();
  const { providers: enabled, offline, failed, signingOut, refresh } = useSession();
  const hash = useSyncExternalStore(
    onHashChange,
    () => location.hash,
    () => '',
  );
  if (hash === '#verify') return <VerifyLogin />;
  return (
    <main className={styles.main}>
      <section className={styles.card}>
        <h1>{t('title')}</h1>
        <p>{t('description')}</p>
        {providers.map((provider) => (
          <a
            key={provider}
            className={styles.button}
            aria-disabled={offline || signingOut || !enabled?.includes(provider)}
            href={
              !offline && !signingOut && enabled?.includes(provider)
                ? '/auth/' + provider + '/start?locale=' + locale
                : undefined
            }
          >
            <ProviderIcon provider={provider} />
            {t(provider)}
          </a>
        ))}
        {hash === '#failed' && <p role="alert">{t('failed')}</p>}
        <div role="status">
          {signingOut
            ? t('pendingLogout')
            : offline
              ? t('offline')
              : failed
                ? t('loadError')
                : enabled?.length === 0
                  ? t('unavailable')
                  : null}
        </div>
        {failed && !offline && (
          <button type="button" onClick={refresh} className={styles.text}>
            {t('retry')}
          </button>
        )}
      </section>
    </main>
  );
}

function VerifyLogin() {
  const t = useTranslations('Account');
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AccountError>();
  return (
    <main className={styles.main}>
      <form
        className={styles.card}
        onSubmit={async (event) => {
          event.preventDefault();
          const code = new FormData(event.currentTarget).get('code');
          setBusy(true);
          const result = await requestAccount('/auth/verify', { code });
          if (result.error) {
            setError(result.error);
            setBusy(false);
          } else {
            openProfile(locale);
          }
        }}
      >
        <h1>{t('verify')}</h1>
        <CodeField recovery />
        {error && <p role="alert">{t(error)}</p>}
        <button className={styles.button} disabled={busy}>
          {t('confirm')}
        </button>
        <a className={styles.text} href={'/' + locale + '/login'}>
          {t('again')}
        </a>
      </form>
    </main>
  );
}
