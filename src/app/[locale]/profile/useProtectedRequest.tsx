import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';

import { CodeField } from '@/auth/CodeField';
import { isPromptPoint, type PromptPoint } from '@/auth/model';

import styles from './account.module.css';
import { Modal } from './Modal';

type Challenge = {
  point: PromptPoint;
  error: 'required' | 'invalid' | 'limited';
  answer: (code: string | null) => void;
};

function ActionChallenge({ point, error, answer }: Challenge) {
  const t = useTranslations('Account');
  return (
    <Modal locked={false} close={() => answer(null)}>
      <form
        className={styles.stack}
        onSubmit={(event) => {
          event.preventDefault();
          answer(String(new FormData(event.currentTarget).get('code')));
        }}
      >
        <h2 id="modal-title">{t(`ask.${point}`)}</h2>
        {error !== 'limited' && <CodeField />}
        {error !== 'required' && <p role="alert">{t(error)}</p>}
        <div className={styles.actions}>
          <button type="button" className={styles.button} onClick={() => answer(null)}>
            {t('cancel')}
          </button>
          {error !== 'limited' && <button className={styles.primary}>{t('confirm')}</button>}
        </div>
      </form>
    </Modal>
  );
}

export function useProtectedRequest() {
  const [challenge, setChallenge] = useState<Challenge>();
  const pending = useRef<Challenge['answer']>(undefined);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pending.current?.(null);
    };
  }, []);
  const protectedRequest = useCallback(async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    while (mounted.current) {
      const response = await fetch(url, { ...init, headers });
      if (response.status !== 428 && response.status !== 429) return response;
      const data = await response
        .clone()
        .json()
        .catch(() => null);
      if (!data || !isPromptPoint(data.point)) return response;
      if (!mounted.current) return null;
      const code = await new Promise<string | null>((resolve) => {
        pending.current = resolve;
        setChallenge({ point: data.point, error: data.error, answer: resolve });
      });
      pending.current = undefined;
      if (mounted.current) setChallenge(undefined);
      if (!code) return null;
      headers.set('x-authenticator-code', code);
    }
    return null;
  }, []);
  return { protectedRequest, codeDialog: challenge && <ActionChallenge {...challenge} /> };
}
