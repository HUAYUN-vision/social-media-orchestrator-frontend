'use client';
import { useLocale } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { RequestProgress } from '@/shared/ui/RequestProgress';

import styles from './account.module.css';
import form from './automations.module.css';
import { useProtectedRequest } from './useProtectedRequest';

const endpoint = '/auth/content-lists';
type Contents = {
  used: number;
  limit: number;
  names: string[];
  entries: { id: number; name: string; text: string; mime: string; filename: string | null }[];
};
function Preview({ src, type, name }: { src: string; type: string; name: string }) {
  if (type.startsWith('image/')) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- private original and blob previews
      <img loading="lazy" src={src} alt={name} style={{ maxWidth: '100%', maxHeight: 240, objectFit: 'contain' }} />
    );
  }
  if (type.startsWith('video/'))
    return (
      <video controls preload="metadata" src={src} aria-label={name} style={{ maxWidth: '100%', maxHeight: 240 }} />
    );
  if (type.startsWith('audio/'))
    return <audio controls preload="metadata" src={src} aria-label={name} style={{ maxWidth: '100%' }} />;
  return null;
}
export function ContentLists({ owner }: { owner: string }) {
  const ru = useLocale() === 'ru';
  const t = (r: string, e: string) => (ru ? r : e);
  const { protectedRequest, codeDialog } = useProtectedRequest();
  const [data, setData] = useState<Contents>(),
    [name, setName] = useState(''),
    [error, setError] = useState(false),
    [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<File>();
  const [previewUrl, setPreviewUrl] = useState('');
  const cancel = useRef(false);
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );
  const [available, setAvailable] = useState<number>();
  const remaining = data ? Math.max(0, data.limit - data.used) : 0;
  const gigabytes = new Intl.NumberFormat(ru ? 'ru' : 'en', {
    style: 'unit',
    unit: 'gigabyte',
    maximumFractionDigits: 2,
  });
  const percent = new Intl.NumberFormat(ru ? 'ru' : 'en', { style: 'percent', maximumFractionDigits: 1 });
  const formatBytes = (n: number) => new Intl.NumberFormat(ru ? 'ru' : 'en', { style: 'unit', unit: 'byte' }).format(n);
  const [progress, setProgress] = useState<number>();
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    fetch(endpoint, { signal: abort.signal, cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const result = await r.json();
        if (!abort.signal.aborted) {
          setData(result);
          setError(false);
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) setError(true);
      });
    return () => abort.abort();
  }, [reload]);
  async function mutate(op: string, fields: Record<string, unknown>, file?: File) {
    cancel.current = false;
    setBusy(true);
    setError(false);
    let pendingToken: string | undefined;
    setAvailable(undefined);
    try {
      let upload;
      if (file) {
        setProgress(0);
        const start = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, owner, op: 'upload', size: file.size, filename: file.name, mime: file.type }),
        });
        if (start.status === 413) {
          setAvailable((await start.json()).available);
          return false;
        }
        if (!start.ok) throw Error();
        const { token } = await start.json();
        pendingToken = token;
        const partSize = 512 * 1024;
        for (let offset = 0; offset < file.size; offset += partSize) {
          if (cancel.current) return false;
          const end = Math.min(offset + partSize, file.size);
          const part = await fetch(endpoint + '?' + new URLSearchParams({ token, offset: String(offset) }), {
            method: 'PUT',
            body: file.slice(offset, end),
          });
          if (!part.ok) throw Error();
          setProgress(Math.floor((end / file.size) * 100));
        }
        if (cancel.current) return false;
        setProgress(undefined);
        upload = { name: file.name, token };
      }
      const r = await protectedRequest(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, owner, op, ...fields, upload }),
      });
      if (!r) return false;
      if (!r.ok) throw Error();
      pendingToken = undefined;
      setData(await r.json());
      return true;
    } catch {
      setError(true);
      return false;
    } finally {
      if (pendingToken)
        await fetch(endpoint + '?' + new URLSearchParams({ token: pendingToken }), { method: 'DELETE' }).catch(
          () => undefined,
        );
      setBusy(false);
      setProgress(undefined);
    }
  }
  return (
    <section className={styles.card}>
      {codeDialog}
      <h2>{t('Списки контента', 'Content lists')}</h2>
      <p>
        {t(
          "Соберите очередь из текстов, файлов или файлов с подписью. Вставьте в сообщение [list('cities')], чтобы взять первую запись из cities. Очередь общая для всех ваших правил.",
          "Build a queue of text, files, or files with captions. Insert [list('cities')] in a message to use the first entry from cities. Your rules share the same queue.",
        )}
      </p>
      {error && (
        <p role="alert">
          {t('Не удалось выполнить запрос.', 'Request failed.')}{' '}
          <button
            onClick={() => {
              setError(false);
              setReload((n) => n + 1);
            }}
          >
            {t('Обновить', 'Refresh')}
          </button>
        </p>
      )}
      {!data && !error && <RequestProgress />}
      {data && (
        <div className={form.editor}>
          <label>
            {t('Выберите список', 'Select list')}
            <select
              disabled={busy}
              value={data.names.includes(name) ? name : ''}
              onChange={(e) => {
                setName(e.target.value);
                setSelected(undefined);
                setPreviewUrl('');
                setAvailable(undefined);
              }}
            >
              <option value="">{t('Новый список', 'New list')}</option>
              {data.names.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <form
            key={name && data.names.includes(name) ? name : 'new'}
            className={form.editor}
            onSubmit={async (e) => {
              e.preventDefault();
              const el = e.currentTarget;
              const f = new FormData(el);
              const file = selected;
              const text = String(f.get('text')).trim();
              if (!text && !file?.size) {
                el.querySelector('textarea')!.setCustomValidity(
                  t('Введите текст или выберите файл.', 'Enter text or choose a file.'),
                );
                el.reportValidity();
                return;
              }
              if (await mutate('append', { text }, file?.size ? file : undefined)) {
                el.reset();
                setSelected(undefined);
                setPreviewUrl('');
              }
            }}
            onInput={(e) => e.currentTarget.querySelector('textarea')!.setCustomValidity('')}
          >
            <label>
              {t('Имя в шаблоне', 'Template name')}
              <input
                disabled={busy}
                required
                pattern="[a-z][a-z0-9_]{0,47}"
                title={t(
                  'До 48 символов. Начните со строчной латинской буквы, затем используйте строчные буквы, цифры и подчёркивания.',
                  'Up to 48 characters. Start with a lowercase Latin letter, then use lowercase letters, digits and underscores.',
                )}
                placeholder="english_words"
                value={name}
                onChange={(e) => {
                  const value = e.target.value;
                  if (data.names.includes(name) || data.names.includes(value)) {
                    setSelected(undefined);
                    setPreviewUrl('');
                    setAvailable(undefined);
                  }
                  setName(value);
                }}
              />
            </label>
            <label>
              {t('Текст или подпись', 'Text or caption')}
              <textarea name="text" maxLength={4096} />
            </label>
            <label>
              {t('Медиафайл', 'Media file')}
              <input
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  setSelected(file);
                  setPreviewUrl(file ? URL.createObjectURL(file) : '');
                  setAvailable(undefined);
                }}
                type="file"
                name="file"
                accept="image/*,video/*,audio/*"
              />
            </label>
            <small>
              {t('Занято', 'Used')} {gigabytes.format(data.used / 1e9)} · {t('Доступно', 'Available')}{' '}
              {gigabytes.format(remaining / 1e9)} ({percent.format(data.limit > 0 ? remaining / data.limit : 0)})
            </small>
            {selected && (
              <div className={form.mediaPreview}>
                <Preview src={previewUrl} type={selected.type} name={selected.name} />
                {busy && !codeDialog && (
                  <RequestProgress kind={progress === undefined ? 'saving' : 'uploading'} percent={progress} />
                )}
              </div>
            )}
            {(available !== undefined || (selected && selected.size > data.limit - data.used)) && (
              <p role="alert">
                {t('Недостаточно места. Не хватает', 'Insufficient storage. Additional space needed')}{' '}
                {formatBytes(Math.max(0, (selected?.size ?? 0) - (available ?? Math.max(0, data.limit - data.used))))}
              </p>
            )}
            {!selected && busy && !codeDialog && <RequestProgress kind="saving" />}
            {progress !== undefined ? (
              <button
                type="button"
                className={styles.button}
                onClick={() => {
                  cancel.current = true;
                }}
              >
                {t('Отменить', 'Cancel')}
              </button>
            ) : (
              <button disabled={busy || !!(selected && selected.size > remaining)} className={styles.button}>
                {t('Добавить в конец списка', 'Append entry')}
              </button>
            )}
          </form>
          {data.names.includes(name) && (
            <>
              <code>{`[list('${name}')]`}</code>
              <ol>
                {data.entries
                  .filter((e) => e.name === name)
                  .map((entry, index) => (
                    <li key={entry.id}>
                      {entry.filename && (
                        <Preview src={endpoint + '?media=' + entry.id} type={entry.mime} name={entry.filename} />
                      )}
                      {entry.text} {entry.filename}{' '}
                      {index > 0 && (
                        <button disabled={busy} onClick={() => void mutate('first', { id: entry.id })}>
                          {t('Сделать следующей', 'Use next')}
                        </button>
                      )}{' '}
                      <button disabled={busy} onClick={() => void mutate('remove', { id: entry.id })}>
                        {t('Убрать', 'Remove')}
                      </button>
                    </li>
                  ))}
              </ol>
              <button
                disabled={busy}
                onClick={() => {
                  if (window.confirm(t('Удалить список со всеми записями?', 'Delete the list and its entries?')))
                    void mutate('delete', {});
                }}
              >
                {t('Удалить список', 'Delete list')}
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
