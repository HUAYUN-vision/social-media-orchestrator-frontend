'use client';
import { useLocale } from 'next-intl';
import { useEffect, useState } from 'react';

import styles from './account.module.css';
import form from './automations.module.css';
import { useProtectedRequest } from './useProtectedRequest';

const endpoint = '/auth/content-lists';
type Contents = { names: string[]; entries: { id: number; name: string; text: string; filename: string | null }[] };
function encode(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]!);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
export function ContentLists({ owner }: { owner: string }) {
  const ru = useLocale() === 'ru';
  const t = (r: string, e: string) => (ru ? r : e);
  const { protectedRequest, codeDialog } = useProtectedRequest();
  const [data, setData] = useState<Contents>(),
    [name, setName] = useState(''),
    [error, setError] = useState(false),
    [busy, setBusy] = useState(false);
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
    setBusy(true);
    setError(false);
    try {
      const attachment = file ? { name: file.name, data: await encode(file) } : undefined;
      const r = await protectedRequest(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, owner, op, ...fields, file: attachment }),
      });
      if (!r) return false;
      if (!r.ok) throw Error();
      setData(await r.json());
      return true;
    } catch {
      setError(true);
      return false;
    } finally {
      setBusy(false);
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
          <button onClick={() => setReload((n) => n + 1)}>{t('Обновить', 'Refresh')}</button>
        </p>
      )}
      {data && (
        <div className={form.editor}>
          <label>
            {t('Выберите список', 'Select list')}
            <select
              disabled={busy}
              value={data.names.includes(name) ? name : ''}
              onChange={(e) => setName(e.target.value)}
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
              const file = f.get('file') as File;
              const text = String(f.get('text')).trim();
              if (file.size > 5 * 1024 * 1024 || (!text && !file.size)) {
                el.querySelector('textarea')!.setCustomValidity(
                  t('Введите текст или выберите файл до 5 МиБ.', 'Enter text or choose a file up to 5 MiB.'),
                );
                el.reportValidity();
                return;
              }
              if (await mutate('append', { text }, file.size ? file : undefined)) {
                el.reset();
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
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              {t('Текст или подпись', 'Text or caption')}
              <textarea name="text" maxLength={4096} />
            </label>
            <label>
              {t('Медиафайл (до 5 МиБ)', 'Media file (up to 5 MiB)')}
              <input type="file" name="file" accept="image/*,video/*,audio/*" />
            </label>
            <button disabled={busy} className={styles.button}>
              {t('Добавить в конец списка', 'Append entry')}
            </button>
          </form>
          {data.names.includes(name) && (
            <>
              <code>{`[list('${name}')]`}</code>
              <ol>
                {data.entries
                  .filter((e) => e.name === name)
                  .map((entry, index) => (
                    <li key={entry.id}>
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
