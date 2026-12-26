'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { requestAccount } from '@/auth/client';
import { CodeField } from '@/auth/CodeField';
import { providers } from '@/auth/model';
import { ProviderIcon } from '@/auth/ProviderIcon';
import { openProfile, RequireGuest } from '@/auth/RequireGuest';
import { useSession } from '@/auth/SessionProvider';
import { readTelegramInitData, subscribeTelegramInitData } from '@/auth/telegram-webapp';
import { useToast } from '@/shared/ui/Toast';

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
  // В миниаппе initData уже подписан Telegram. Кнопка отправляет его сюда и не открывает OAuth.
  const initData = useSyncExternalStore(subscribeTelegramInitData, readTelegramInitData, () => '');
  const [busy, setBusy] = useState(false);
  const [webAppFailed, setWebAppFailed] = useState(false);
  const { show: notify, node: toastNode } = useToast();
  const loginFailed = hash === '#failed' || webAppFailed;
  useEffect(() => {
    if (loginFailed) notify('bad', t('failed'));
  }, [loginFailed, notify, t]);
  useEffect(() => {
    if (initData) window.Telegram?.WebApp?.ready?.();
  }, [initData]);
  if (hash === '#verify') return <VerifyLogin />;
  const locked = offline || signingOut || busy;
  const loginWithTelegram = async () => {
    if (!initData || locked) return;
    setBusy(true);
    setWebAppFailed(false);
    const result = await requestAccount('/auth/telegram/webapp', { initData });
    if (result.verify) {
      location.hash = '#verify';
      setBusy(false);
      return;
    }
    if (result.error || result.ok !== true) {
      setWebAppFailed(true);
      setBusy(false);
      return;
    }
    openProfile(locale);
  };
  return (
    <main className={styles.main}>
      <section className={styles.card}>
        <h1>{t('title')}</h1>
        <p>{t('description')}</p>
        {providers.map((provider) =>
          provider === 'telegram' && initData ? (
            <button
              key={provider}
              type="button"
              className={styles.button}
              aria-disabled={locked}
              disabled={locked}
              onClick={loginWithTelegram}
            >
              <ProviderIcon provider={provider} />
              {t(provider)}
            </button>
          ) : (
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
          ),
        )}
        {toastNode}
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
  const { show: notify, node: toastNode } = useToast();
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
            notify('bad', t(result.error));
            setBusy(false);
          } else {
            openProfile(locale);
          }
        }}
      >
        <h1>{t('verify')}</h1>
        <CodeField recovery />
        {toastNode}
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
