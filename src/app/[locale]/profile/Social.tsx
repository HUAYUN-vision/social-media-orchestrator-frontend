import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';

import { NetworkAvatar } from '@/shared/ui/NetworkAvatar';
import { RequestProgress } from '@/shared/ui/RequestProgress';

import styles from './account.module.css';
import { useProtectedRequest } from './useProtectedRequest';

type Status = {
  configured: boolean;
  accounts: { telegramId: string; name: string; online: boolean }[];
  login?: { qr?: string; code?: boolean; invalidCode?: boolean; password?: boolean; failed?: boolean };
};

export function Social({ id }: { id: string }) {
  const { protectedRequest, codeDialog } = useProtectedRequest();
  const t = useTranslations('Account');
  const [status, setStatus] = useState<Status>();
  const [phoneForm, setPhoneForm] = useState(false);
  const [limited, setLimited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState<string>();
  const [failed, setFailed] = useState(false);
  const version = useRef(0);
  const login = status?.login;
  const pending = login && !login.failed;

  const update = useCallback(
    async (command?: Record<string, string>) => {
      const current = ++version.current;
      if (command) {
        setBusy(true);
        setLimited(false);
      }
      try {
        const response = command
          ? await protectedRequest('/auth/social', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id, ...command }),
            })
          : await fetch('/auth/social', { cache: 'no-store' });
        if (!response) return;
        if (response.status === 429 && command?.action === 'phone') {
          setLimited(true);
          return;
        }
        if (!response.ok) throw Error();
        const data = await response.json();
        if (data.id !== id) throw Error();
        if (current === version.current) {
          if (data.login && !data.login.failed) setPhoneForm(false);
          if (command?.action === 'remove') setLogoutFailed(undefined);
          setStatus(data);
          setFailed(false);
        }
      } catch {
        if (current === version.current) {
          if (command?.action === 'remove') setLogoutFailed(command.telegramId);
          else setFailed(true);
        }
      } finally {
        if (command) setBusy(false);
      }
    },
    [id, protectedRequest],
  );

  useEffect(() => {
    if (busy) return;
    const timer = setTimeout(() => void update(), !status && !failed ? 0 : pending ? 1500 : 15000);
    return () => {
      clearTimeout(timer);
    };
  }, [busy, status, pending, failed, update]);

  return (
    <section className={styles.card}>
      {codeDialog}
      {!status && !failed && !busy && <RequestProgress />}
      {busy && !codeDialog && <RequestProgress kind="processing" />}
      <div className={`${styles.row} ${styles.head}`}>
        <NetworkAvatar network="telegram" />
        <div className={styles.detail}>
          <h2>Telegram</h2>
        </div>
        {pending || phoneForm ? (
          <button
            className={styles.button}
            disabled={busy}
            onClick={() => {
              setLimited(false);
              setPhoneForm(false);
              if (pending) void update({ action: 'cancel' });
            }}
          >
            {t('cancel')}
          </button>
        ) : (
          <div className={styles.actions}>
            <button className={styles.button} disabled={busy || !status?.configured} onClick={() => setPhoneForm(true)}>
              {t('tgByPhone')}
            </button>
            <button
              className={styles.primary}
              disabled={busy || !status?.configured}
              onClick={() => update({ action: 'start' })}
            >
              {t(status?.accounts.length ? 'tgAdd' : 'tgLogin')} · QR
            </button>
          </div>
        )}
      </div>
      <p>{t('tgAccess')}</p>
      {status && !status.configured && <p role="status">{t('tgMissing')}</p>}
      {limited && <p role="alert">{t('tgLimited')}</p>}
      {phoneForm && (
        <form
          className={styles.stack}
          onSubmit={(event) => {
            event.preventDefault();
            const input = event.currentTarget.elements.namedItem('phone') as HTMLInputElement;
            const phone = input.value.replace(/[ ()-]/g, '');
            if (!/^\+[1-9]\d{6,14}$/.test(phone)) {
              input.setCustomValidity(t('tgPhone'));
              input.reportValidity();
              return;
            }
            void update({ action: 'phone', phone });
          }}
        >
          <label className={styles.name}>
            {t('tgPhone')}
            <input
              type="tel"
              name="phone"
              placeholder="+1 202 555 0123"
              required
              autoComplete="tel"
              maxLength={40}
              onInput={(e) => e.currentTarget.setCustomValidity('')}
            />
          </label>
          <button className={styles.primary} disabled={busy}>
            {t('tgRequest')}
          </button>
        </form>
      )}
      {(failed || (!phoneForm && login?.failed)) && <p role="alert">{t('tgFailed')}</p>}
      {pending &&
        (login.password || login.code ? (
          <form
            key={login.code ? 'code' : 'password'}
            className={styles.stack}
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const field = login.code ? 'code' : 'password';
              const value = String(new FormData(form).get(field));
              form.reset();
              void update({ action: field, [field]: value });
            }}
          >
            {login.invalidCode && <p role="alert">{t('tgInvalidCode')}</p>}
            {login.code ? (
              <label className={styles.name}>
                {t('tgCode')}
                <input
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{4,10}"
                  maxLength={10}
                  required
                />
              </label>
            ) : (
              <label className={styles.name}>
                {t('tgPassword')}
                <input name="password" type="password" autoComplete="off" required maxLength={512} />
              </label>
            )}
            <button disabled={busy} className={styles.primary}>
              {t('tgLogin')}
            </button>
          </form>
        ) : login.qr ? (
          <div className={styles.stack}>
            <p>{t('tgScan')}</p>
            <Image unoptimized className={styles.qr} src={login.qr} width={220} height={220} alt="Telegram QR" />
          </div>
        ) : (
          <p role="status">{t('tgWait')}</p>
        ))}
      {status?.accounts.map(({ telegramId, name, online }) => (
        <div key={telegramId} className={styles.row}>
          <div className={styles.detail}>
            <strong>{name}</strong>
            <p>ID {telegramId}</p>
            {logoutFailed === telegramId ? (
              <p role="alert">{t('tgLogoutFailed')}</p>
            ) : (
              !online && <p>{t('tgOffline')}</p>
            )}
          </div>
          <button className={styles.danger} disabled={busy} onClick={() => update({ action: 'remove', telegramId })}>
            {t('tgRemove')}
          </button>
        </div>
      ))}
    </section>
  );
}
