import { Check, KeyRound, Laptop, RefreshCw, Smartphone } from 'lucide-react';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react';

import { requestAccount, type AccountError } from '@/auth/client';
import { CodeField } from '@/auth/CodeField';
import { providers, type Account, type DeviceSession, type Provider } from '@/auth/model';
import { ProviderIcon } from '@/auth/ProviderIcon';
import { useSession } from '@/auth/SessionProvider';

import styles from './account.module.css';

type Prompt =
  | { action: 'enable'; qr: string; secret: string }
  | { action: 'disable' }
  | { action: 'link'; provider: Provider }
  | { action: 'revoke'; session: DeviceSession }
  | { action: 'codes'; codes: string[] };

const providerNames = { google: 'Google', telegram: 'Telegram' };

function Modal({ children, close, locked }: { children: ReactNode; close: () => void; locked: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="modal-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!locked) close();
      }}
    >
      {children}
    </dialog>
  );
}

export function Security({ id, sessions }: { id: string; sessions: boolean }) {
  const t = useTranslations('Account');
  const auth = useTranslations('AuthPage');
  const loading = useTranslations('Loading');
  const locale = useLocale();
  const { providers: available, logout, refresh } = useSession();
  const [account, setAccount] = useState<Account>();
  const [prompt, setPrompt] = useState<Prompt>();
  const [error, setError] = useState<AccountError>();
  const [notice, setNotice] = useState<'success' | 'ended'>();
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);

  const [version, load] = useReducer((version: number) => version + 1, 0);

  useEffect(() => {
    let cancelled = false;
    const current = ++revision.current;
    void requestAccount('/auth/account').then((result) => {
      if (cancelled || current !== revision.current) return;
      if (!result.account || result.id !== id) {
        setError(result.error ?? 'unauthorized');
        if (result.error === 'unauthorized') refresh();
        return;
      }
      setAccount(result.account);
      setError(undefined);
      if (!sessions) {
        const hash = location.hash;
        if (hash === '#linked') setNotice('success');
        if (hash === '#failed' || hash === '#conflict') setError(hash === '#failed' ? 'failed' : 'conflict');
        if (hash) history.replaceState(history.state, '', location.pathname);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [id, sessions, refresh, version]);

  function show(next?: Prompt) {
    setError(undefined);
    setNotice(undefined);
    setPrompt(next);
  }

  async function submit(command: object, code?: FormDataEntryValue | null) {
    revision.current++;
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    const result = await requestAccount('/auth/account', { id, command, code: code ?? '' });
    if (result.url) {
      location.assign(result.url);
      return;
    }
    setBusy(false);
    if (result.error) {
      setError(result.error);
      if (result.error === 'unauthorized') refresh();
      return;
    }
    if (result.signedOut) {
      logout();
      return;
    }
    if (result.account) setAccount(result.account);
    if (result.setup) setPrompt({ action: 'enable', ...result.setup });
    else if (result.codes) setPrompt({ action: 'codes', codes: result.codes });
    else {
      setPrompt(undefined);
      if (sessions) setNotice('ended');
    }
  }

  const alert = error && <p role="alert">{t(error)}</p>;
  if (!account)
    return error ? (
      <div className={styles.card}>
        {alert}
        <button className={styles.button} onClick={load}>
          {auth('retry')}
        </button>
      </div>
    ) : (
      <p role="status">{loading('label')}</p>
    );
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
  const factor = account.protected;
  return (
    <>
      {!prompt && alert}
      {notice && (
        <span role="status" className={styles.good}>
          <Check size={16} />
          {t(notice)}
        </span>
      )}
      {sessions ? (
        <section className={styles.card}>
          <div className={styles.row}>
            <div className={styles.detail}>
              <h2>{t('devices')}</h2>
              <p>{t('devicesHint')}</p>
            </div>
            <button className={styles.button} aria-label={auth('retry')} title={auth('retry')} onClick={load}>
              <RefreshCw size={17} />
            </button>
          </div>
          {account.sessions.map((session) => {
            const Device = /ios|iphone|android|ipad/i.test(session.device ?? '') ? Smartphone : Laptop;
            return (
              <div key={session.id} className={styles.row}>
                <span className={styles.icon}>
                  <Device size={21} />
                </span>
                <div className={styles.detail}>
                  <strong>{session.device ?? t('device')}</strong>
                  {session.current && <span className={styles.badge}>{t('current')}</span>}
                  <p>
                    {t('created', { provider: providerNames[session.provider], date: dates.format(session.created) })}
                  </p>
                  <p>{t('seen', { date: dates.format(session.seen) })}</p>
                </div>
                <button className={styles.danger} onClick={() => show({ action: 'revoke', session })}>
                  {t('end')}
                </button>
              </div>
            );
          })}
        </section>
      ) : (
        <>
          <section className={styles.card}>
            <div>
              <h2>{t('factor')}</h2>
              <p>{t('factorHint')}</p>
            </div>
            <div className={styles.row}>
              <span className={styles.icon}>
                <KeyRound size={20} />
              </span>
              <div className={styles.detail}>
                <strong>Google Authenticator</strong>
                <p className={factor ? styles.good : undefined}>{t(factor ? 'enabled' : 'disabled')}</p>
              </div>
              <button
                disabled={busy}
                className={factor ? styles.button : styles.primary}
                onClick={() => (factor ? show({ action: 'disable' }) : submit({ action: 'setup' }))}
              >
                {t(factor ? 'disable' : 'enable')}
              </button>
            </div>
          </section>
          <section className={styles.card}>
            <div>
              <h2>{t('methods')}</h2>
              <p>{t('methodsHint')}</p>
            </div>
            {providers.map((provider) => (
              <div key={provider} className={styles.row}>
                <span className={styles.icon}>
                  <ProviderIcon provider={provider} />
                </span>
                <strong className={styles.detail}>{providerNames[provider]}</strong>
                {account.linked.includes(provider) ? (
                  <span className={styles.good}>
                    <Check size={16} />
                    {t('linked')}
                  </span>
                ) : available?.includes(provider) ? (
                  <button className={styles.button} disabled={busy} onClick={() => show({ action: 'link', provider })}>
                    {t('link')}
                  </button>
                ) : (
                  <p>{t('unavailable')}</p>
                )}
              </div>
            ))}
          </section>
        </>
      )}
      {prompt && (
        <Modal key={prompt.action} close={() => show()} locked={busy || prompt.action === 'codes'}>
          {prompt.action === 'codes' ? (
            <div className={styles.stack}>
              <h2 id="modal-title">{t('codes')}</h2>
              <p>{t('codesHint')}</p>
              <div className={styles.codes}>
                {prompt.codes.map((code) => (
                  <code key={code}>{code}</code>
                ))}
              </div>
              <a
                className={styles.button}
                download="recovery-codes.txt"
                href={'data:text/plain;charset=utf-8,' + encodeURIComponent(prompt.codes.join('\n'))}
              >
                {t('download')}
              </a>
              <button className={styles.primary} onClick={() => show()}>
                {t('done')}
              </button>
            </div>
          ) : (
            <form
              className={styles.stack}
              onSubmit={(event) => {
                event.preventDefault();
                const command =
                  prompt.action === 'link'
                    ? { ...prompt, locale }
                    : prompt.action === 'revoke'
                      ? { action: 'revoke', target: prompt.session.id }
                      : { action: prompt.action };
                void submit(command, new FormData(event.currentTarget).get('code'));
              }}
            >
              {prompt.action === 'enable' && (
                <>
                  <h2 id="modal-title">{t('setup')}</h2>
                  <p>{t('instructions')}</p>
                  <Image className={styles.qr} src={prompt.qr} width={200} height={200} unoptimized alt="QR" />
                  <details>
                    <summary>{t('manual')}</summary>
                    <code>{prompt.secret}</code>
                  </details>
                </>
              )}
              {prompt.action === 'link' && (
                <>
                  <h2 id="modal-title">{t('linkTitle', { provider: providerNames[prompt.provider] })}</h2>
                  <p>{t('linkHint', { provider: providerNames[prompt.provider] })}</p>
                </>
              )}
              {prompt.action === 'disable' && <h2 id="modal-title">{t('disableTitle')}</h2>}
              {prompt.action === 'revoke' && (
                <>
                  <h2 id="modal-title">{t('endTitle')}</h2>
                  <p>
                    {prompt.session.current
                      ? t('endCurrent')
                      : t('endHint', { device: prompt.session.device ?? t('device') })}
                  </p>
                </>
              )}
              {(factor || prompt.action === 'enable') && <CodeField recovery={prompt.action === 'disable'} />}
              {alert}
              <div className={styles.actions}>
                <button type="button" className={styles.button} disabled={busy} onClick={() => show()}>
                  {t('cancel')}
                </button>
                <button className={styles.primary} disabled={busy}>
                  {t(prompt.action === 'link' ? 'continue' : 'confirm')}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
