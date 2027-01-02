import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';

import { NetworkAvatar } from '@/shared/ui/NetworkAvatar';
import { RequestProgress } from '@/shared/ui/RequestProgress';

import styles from './account.module.css';
import { useProtectedRequest } from './useProtectedRequest';

type Account = { id: string; username: string; expired?: boolean; needsConsent?: boolean };
type Status = { id: string; configured: boolean; accounts: Account[] };
type Notice = 'connected' | 'cancelled' | 'failed';

export function SocialConnection({ id, network }: { id: string; network: 'instagram' | 'youtube' }) {
  const { protectedRequest, codeDialog } = useProtectedRequest();
  const title = network === 'instagram' ? 'Instagram' : 'YouTube';
  const t = useTranslations(title);
  const endpoint = '/auth/' + network;
  const locale = useLocale();
  const [status, setStatus] = useState<Status>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const [loadError, setLoadError] = useState(false);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const response = await fetch(endpoint, { cache: 'no-store', signal });
        if (!response.ok) throw Error();
        const data: Status = await response.json();
        if (data.id !== id) throw Error();
        if (!signal?.aborted) {
          setStatus(data);
          setLoadError(false);
        }
      } catch {
        if (!signal?.aborted) setLoadError(true);
      }
    },
    [id, endpoint],
  );
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void load(controller.signal);
      const url = new URL(location.href);
      const result = url.searchParams.get(network);
      if (result === 'failed' || result === 'cancelled' || result === 'connected') {
        setNotice(result);
        url.searchParams.delete(network);
        history.replaceState(history.state, '', url);
      }
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [load, network]);
  async function submit(action: 'connect' | 'remove', account?: string) {
    setBusy(true);
    setNotice(undefined);
    try {
      const response = await protectedRequest(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action, account, locale }),
      });
      if (!response) {
        setBusy(false);
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (action === 'connect') {
        location.assign(data.url);
        return;
      }
      setStatus((current) => current && { ...current, accounts: data.accounts });
    } catch {
      setNotice('failed');
    }
    setBusy(false);
  }
  return (
    <section className={styles.card}>
      {codeDialog}
      {!status && !loadError && !busy && <RequestProgress />}
      {busy && !codeDialog && <RequestProgress kind="processing" />}
      <div className={styles.row}>
        <NetworkAvatar network={network} />
        <div className={styles.detail}>
          <h2>{title}</h2>
        </div>
      </div>
      <div>
        <h3>{t('how')}</h3>
        <ol className={styles.instructions}>
          {network === 'instagram' && <li>{t('switch')}</li>}
          <li>{t('login')}</li>
          <li>{t('allow')}</li>
        </ol>
      </div>
      {notice && <p role={notice === 'failed' ? 'alert' : 'status'}>{t(notice)}</p>}
      {loadError && (
        <div>
          <p role="alert">{t('loadError')}</p>
          <button
            className={styles.button}
            onClick={() => {
              setLoadError(false);
              void load();
            }}
          >
            {t('retry')}
          </button>
        </div>
      )}
      {status && !status.configured && <p>{t('unavailable')}</p>}
      {status?.accounts.map((account) => (
        <div key={account.id} className={styles.row}>
          <div className={styles.detail}>
            <strong>
              {network === 'instagram' && '@'}
              {account.username}
            </strong>
            <p>{account.needsConsent ? t('needsConsent') : account.expired ? t('expired') : t('active')}</p>
          </div>
          <button className={styles.button} disabled={busy} onClick={() => void submit('remove', account.id)}>
            {t('remove')}
          </button>
        </div>
      ))}
      <div className={styles.actions}>
        <button
          className={styles.primary}
          disabled={busy || !status?.configured}
          onClick={() => void submit('connect')}
        >
          {t('connect')}
        </button>
      </div>
    </section>
  );
}
