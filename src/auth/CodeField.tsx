import { useTranslations } from 'next-intl';
import { useState } from 'react';

import styles from './CodeField.module.css';

export function CodeField({ recovery = false }: { recovery?: boolean }) {
  const t = useTranslations('Account');
  const [backup, setBackup] = useState(false);
  return (
    <div className={styles.field}>
      <label>
        {backup ? t('backup') : t('code')}
        <input
          key={String(backup)}
          name="code"
          required
          autoComplete="one-time-code"
          inputMode={backup ? 'text' : 'numeric'}
          maxLength={backup ? 16 : 6}
          pattern={backup ? '[a-fA-F0-9]{16}' : '[0-9]{6}'}
          placeholder={backup ? '••••••••••••••••' : '000000'}
        />
      </label>
      {!backup && <p>{t('codeHint')}</p>}
      {recovery && (
        <button type="button" onClick={() => setBackup(!backup)}>
          {t(backup ? 'useApp' : 'recovery')}
        </button>
      )}
    </div>
  );
}
