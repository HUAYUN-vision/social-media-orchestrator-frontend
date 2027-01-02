import { Check, ChevronDown, KeyRound, Laptop, RefreshCw, Smartphone } from 'lucide-react';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';

import { useAccount } from '@/auth/account-cache';
import { requestAccount } from '@/auth/client';
import { CodeField } from '@/auth/CodeField';
import {
  accountPrompts,
  promptPoints,
  providers,
  validAccount,
  type Account,
  type DeviceSession,
  type PromptPoint,
  type Provider,
} from '@/auth/model';
import { ProviderIcon } from '@/auth/ProviderIcon';
import { useSession } from '@/auth/SessionProvider';
import { RequestProgress } from '@/shared/ui/RequestProgress';
import { Toast, useToast } from '@/shared/ui/Toast';

import styles from './account.module.css';
import { Modal } from './Modal';

type Prompt =
  | { action: 'enable'; qr: string; secret: string }
  | { action: 'disable' }
  | { action: 'link'; provider: Provider }
  | { action: 'unlink'; provider: Provider }
  | { action: 'revoke'; session: DeviceSession }
  | { action: 'prompts'; point: PromptPoint; enabled: boolean }
  | { action: 'codes'; codes: string[] };

function needsCode(account: Account, prompt: Prompt) {
  if (prompt.action === 'enable' || prompt.action === 'disable') return true;
  if (!account.protected || prompt.action === 'codes') return false;
  const points = accountPrompts(account);
  if (prompt.action === 'revoke') return prompt.session.current || points.includes('revoke');
  if (prompt.action === 'link' || prompt.action === 'unlink') return points.includes('methods');
  return points.includes('policy');
}

function commandFor(prompt: Prompt, locale: string) {
  switch (prompt.action) {
    case 'codes':
      return null;
    case 'link':
      return { action: 'link', provider: prompt.provider, locale };
    case 'unlink':
      return { action: 'unlink', provider: prompt.provider };
    case 'revoke':
      return { action: 'revoke', target: prompt.session.id };
    case 'prompts':
      return { action: 'prompts', point: prompt.point, enabled: prompt.enabled };
    default:
      return { action: prompt.action };
  }
}

const providerNames = { google: 'Google', telegram: 'Telegram' };

export function Security({ id, sessions }: { id: string; sessions: boolean }) {
  const t = useTranslations('Account');
  const auth = useTranslations('AuthPage');
  const loading = useTranslations('Loading');
  const locale = useLocale();
  const { providers: available, logout, refresh, offline } = useSession();
  const { account, syncing, failed, refresh: reload, save } = useAccount();
  const [prompt, setPrompt] = useState<Prompt>();
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showLoadError, setShowLoadError] = useState(true);
  const hideLoadError = useCallback(() => setShowLoadError(false), []);
  const { show: notify, clear: dismiss, node: toastNode } = useToast();

  useEffect(() => {
    if (sessions) return;
    const hash = location.hash;
    if (!hash) return;
    history.replaceState(history.state, '', location.pathname);
    void Promise.resolve().then(() => {
      if (hash === '#linked') notify('good', t('success'));
      if (hash === '#failed') notify('bad', t('failed'));
      if (hash === '#conflict') notify('bad', t('conflict'));
    });
  }, [notify, sessions, t]);

  function show(next?: Prompt) {
    dismiss();
    setPrompt(next);
  }

  async function submit(command: object, code?: FormDataEntryValue | null) {
    setBusy(true);
    dismiss();
    const result = await requestAccount('/auth/account', { id, command, code: code ?? '' });
    if (result.url) {
      location.assign(result.url);
      return;
    }
    setBusy(false);
    if (result.error) {
      notify('bad', t(result.error));
      if (result.error === 'unauthorized') refresh();
      return;
    }
    if (result.signedOut) {
      logout();
      return;
    }
    if (validAccount(result.account)) await save(result.account).catch(reload);
    if (result.setup) setPrompt({ action: 'enable', ...result.setup });
    else if (result.codes) setPrompt({ action: 'codes', codes: result.codes });
    else {
      setPrompt(undefined);
      if (sessions) notify('good', t('ended'));
      else if ('point' in command) notify('good', t('saved'));
    }
  }

  function changePrompt(point: PromptPoint, enabled: boolean) {
    if (!account || busy) return;
    if (accountPrompts(account).includes('policy')) show({ action: 'prompts', point, enabled });
    else void submit({ action: 'prompts', point, enabled });
  }

  if (!account)
    return failed && !syncing ? (
      <>
        {toastNode}
        {showLoadError && (
          <Toast tone="bad" onClose={hideLoadError}>
            {t('failed')}
          </Toast>
        )}
        <div className={styles.card}>
          <button
            className={styles.button}
            onClick={() => {
              setShowLoadError(true);
              reload();
            }}
          >
            {auth('retry')}
          </button>
        </div>
      </>
    ) : (
      <>
        {toastNode}
        <p role="status">{loading('label')}</p>
      </>
    );
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
  const factor = account.protected;
  return (
    <>
      {toastNode}
      {sessions ? (
        <section className={styles.card}>
          <div className={styles.row}>
            <div className={styles.detail}>
              <h2>{t('devices')}</h2>
              <p>{t('devicesHint')}</p>
            </div>
            <button className={styles.button} aria-label={auth('retry')} title={auth('retry')} onClick={reload}>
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
                <button
                  className={styles.danger}
                  disabled={offline}
                  onClick={() => show({ action: 'revoke', session })}
                >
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
                disabled={busy || offline}
                className={factor ? styles.button : styles.primary}
                onClick={() => (factor ? show({ action: 'disable' }) : submit({ action: 'setup' }))}
              >
                {t(factor ? 'disable' : 'enable')}
              </button>
            </div>
            {factor && (
              <div className={styles.asks}>
                <button
                  type="button"
                  className={styles.disclosure}
                  aria-expanded={expanded}
                  aria-controls="prompt-points"
                  onClick={() => setExpanded(!expanded)}
                >
                  {t('asks')}
                  <ChevronDown size={18} aria-hidden="true" />
                </button>
                <div id="prompt-points" hidden={!expanded}>
                  {busy && !prompt && <RequestProgress kind="saving" />}
                  <p>{t('asksHint')}</p>
                  {promptPoints.map((point) => {
                    const on = accountPrompts(account).includes(point);
                    return (
                      <div key={point} className={styles.row}>
                        <div className={styles.detail}>
                          <strong>{t(`ask.${point}`)}</strong>
                          <p>{t(`ask.${point}Hint`)}</p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          className={styles.switch}
                          aria-checked={on}
                          aria-label={t(`ask.${point}`)}
                          disabled={busy || offline}
                          onClick={() => changePrompt(point, !on)}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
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
                  <>
                    <span className={styles.good}>
                      <Check size={16} />
                      {t('linked')}
                    </span>
                    {account.linked.length > 1 && (
                      <button
                        className={styles.danger}
                        disabled={busy || offline}
                        onClick={() => show({ action: 'unlink', provider })}
                      >
                        {t('unlink')}
                      </button>
                    )}
                  </>
                ) : available?.includes(provider) ? (
                  <button
                    className={styles.button}
                    disabled={busy || offline}
                    onClick={() => show({ action: 'link', provider })}
                  >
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
                const command = commandFor(prompt, locale);
                if (command) void submit(command, new FormData(event.currentTarget).get('code'));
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
              {prompt.action === 'unlink' && (
                <>
                  <h2 id="modal-title">{t('unlinkTitle', { provider: providerNames[prompt.provider] })}</h2>
                  <p>{t('unlinkHint', { provider: providerNames[prompt.provider] })}</p>
                </>
              )}
              {prompt.action === 'prompts' && (
                <>
                  <h2 id="modal-title">{t('asksTitle')}</h2>
                  <p>{t(prompt.enabled ? 'askOn' : 'askOff', { point: t(`ask.${prompt.point}`) })}</p>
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
              {busy && <RequestProgress kind="processing" />}
              {needsCode(account, prompt) && <CodeField recovery={prompt.action === 'disable'} />}
              <div className={styles.actions}>
                <button type="button" className={styles.button} disabled={busy} onClick={() => show()}>
                  {t('cancel')}
                </button>
                <button className={styles.primary} disabled={busy || offline}>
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
