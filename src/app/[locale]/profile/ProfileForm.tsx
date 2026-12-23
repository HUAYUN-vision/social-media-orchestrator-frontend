import { Camera, Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { requestAccount, type AccountError } from '@/auth/client';
import type { User } from '@/auth/model';
import { useSession } from '@/auth/SessionProvider';
import { Avatar } from '@/shared/ui/Avatar/Avatar';

import styles from './account.module.css';

export function ProfileForm({ user }: { user: User }) {
  const t = useTranslations('Account');
  const { updateUser, offline } = useSession();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState<string>();
  const [photo, setPhoto] = useState<{ file: File; preview: string } | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AccountError>();
  const [saved, setSaved] = useState(false);
  const preview = photo === undefined ? user.photoData : photo?.preview;
  const displayName = name ?? user.name;

  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo.preview);
    },
    [photo],
  );

  function select(file?: File) {
    if (!file) return;
    setSaved(false);
    if (!['image/jpeg', 'image/webp', 'image/png'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError('badPhoto');
      return;
    }
    setError(undefined);
    setPhoto({ file, preview: URL.createObjectURL(file) });
  }

  return (
    <form
      className={styles.card}
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setSaved(false);
        const data = new FormData();
        data.set('name', displayName.trim());
        data.set('id', user.id);
        if (photo) data.set('photo', photo.file);
        if (photo === null) data.set('remove', 'true');
        const result = await requestAccount('/auth/profile', data);
        setError(result.error);
        if (result.user) {
          await updateUser(result.user);
          setSaved(true);
          setName(undefined);
          setPhoto(undefined);
        }
        setBusy(false);
      }}
    >
      <h2>{t('personal')}</h2>
      <div className={styles.picture}>
        <Avatar size={88} name={displayName} photo={preview} />
        <div>
          <input
            hidden
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              select(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.button}
              disabled={busy || offline}
              onClick={() => input.current?.click()}
            >
              <Camera size={17} />
              {t(preview ? 'replace' : 'upload')}
            </button>
            {preview && (
              <button
                type="button"
                disabled={busy || offline}
                className={styles.danger}
                onClick={() => {
                  setPhoto(null);
                  setSaved(false);
                  setError(undefined);
                }}
              >
                {t('remove')}
              </button>
            )}
          </div>
          <p>{t('photoHint')}</p>
        </div>
      </div>
      <label className={styles.name}>
        {t('name')}
        <input
          type="text"
          autoComplete="name"
          disabled={busy || offline}
          value={displayName}
          required
          maxLength={100}
          onChange={(event) => {
            setName(event.target.value);
            setSaved(false);
            setError(undefined);
          }}
        />
      </label>
      {error && <p role="alert">{t(error)}</p>}
      <div className={styles.footer}>
        {saved && (
          <span role="status" className={styles.good}>
            <Check size={16} />
            {t('saved')}
          </span>
        )}
        <button
          className={styles.primary}
          disabled={
            offline || busy || !displayName.trim() || saved || (displayName.trim() === user.name && photo === undefined)
          }
        >
          {t('save')}
        </button>
      </div>
    </form>
  );
}
