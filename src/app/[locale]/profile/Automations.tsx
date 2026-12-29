'use client';
import { useLocale } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import {
  localTime,
  nextScheduledTime,
  matches,
  renderText,
  ruleSchema,
  type Dialog,
  type Rule,
} from '@/automation/model';
import { PageLink } from '@/i18n/PageLink';
import { Avatar } from '@/shared/ui/Avatar/Avatar';

import styles from './account.module.css';
import form from './automations.module.css';

type Saved = Rule & { id: string };
type Data = {
  rules: Saved[];
  accounts: { telegramId: string; name: string }[];
  history: { id: string; action: number; status: string; created: number }[];
};
const endpoint = '/auth/automations';
async function read<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', signal });
  if (!res.ok) throw Error();
  return res.json();
}
function controlProps(field: string, invalid: boolean) {
  return {
    'data-field': field,
    'aria-invalid': invalid || undefined,
    'aria-describedby': invalid ? 'issue-' + field : undefined,
  };
}
function DialogPicker({
  field,
  label,
  items,
  selected,
  multiple = false,
  onChange,
}: {
  field?: ReturnType<typeof controlProps>;
  label: string;
  items: Dialog[];
  selected: string[];
  multiple?: boolean;
  onChange: (ids: string[]) => void;
}) {
  const ru = useLocale() === 'ru';
  const details = useRef<HTMLDetailsElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const chosen = items.find((d) => d.id === selected[0]);
  const filtered = items.filter((d) => d.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  function close() {
    if (details.current) {
      details.current.open = false;
      details.current.querySelector('summary')?.focus();
    }
  }
  return (
    <details
      className={form.picker}
      ref={details}
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        setQuery('');
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
      }}
    >
      <summary {...field}>
        {label}{' '}
        {multiple ? (
          '(' + selected.length + ')'
        ) : chosen ? (
          <>
            <Avatar name={chosen.name} photo={chosen.photo} size={26} /> {chosen.name}
          </>
        ) : (
          selected[0]
        )}
      </summary>
      {open && (
        <div>
          <input
            type="search"
            aria-label={ru ? 'Поиск по названию' : 'Search by name'}
            placeholder={ru ? 'Поиск по названию' : 'Search by name'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className={form.peers}>
            {filtered.map((d) => (
              <button
                type="button"
                key={d.id}
                aria-pressed={selected.includes(d.id)}
                onClick={() => {
                  onChange(
                    multiple
                      ? selected.includes(d.id)
                        ? selected.filter((v) => v !== d.id)
                        : [...selected, d.id]
                      : [d.id],
                  );
                  if (!multiple) close();
                }}
              >
                <Avatar name={d.name} photo={d.photo} size={32} loading="lazy" /> {d.name}{' '}
                {selected.includes(d.id) && '✓'}
              </button>
            ))}
            {!filtered.length && <span>{ru ? 'Ничего не найдено' : 'No matches'}</span>}
          </div>
        </div>
      )}
    </details>
  );
}
type BotStatus = { status: 'ready' | 'unavailable' | 'unconfigured' | 'unknown'; username?: string };
function RecipientStatus({
  account,
  recipient,
  field,
  initial,
}: {
  account: string;
  recipient: string;
  field: string;
  initial?: BotStatus;
}) {
  const ru = useLocale() === 'ru';
  const [result, setResult] = useState<BotStatus | undefined>(initial);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (initial && attempt === 0) return;
    const controller = new AbortController();
    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'recipientStatus', account, recipient }),
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return (await r.json()) as BotStatus;
      })
      .then((r) => {
        if (!controller.signal.aborted) setResult(r);
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ status: 'unknown' });
      });
    return () => controller.abort();
  }, [account, recipient, attempt, initial]);
  const messages = {
    ready: ru ? 'Бот может отправлять уведомления получателю.' : 'The bot can notify this recipient.',
    unavailable: ru
      ? 'Получателю нужно открыть бота, разблокировать его при необходимости и нажать «Старт».'
      : 'The recipient needs to open the bot, unblock it if needed and press Start.',
    unconfigured: ru ? 'Бот уведомлений не настроен.' : 'The notification bot is not configured.',
    unknown: ru ? 'Не удалось проверить доступность бота.' : 'Could not check bot availability.',
  };
  return (
    <div>
      <p id={'status-' + field} data-recipient-field={field} data-status={result?.status || 'pending'} role="status">
        {result ? messages[result.status] : ru ? 'Проверяем доступность бота…' : 'Checking bot availability…'}
      </p>
      {result?.username && (
        <p>
          <a href={'https://t.me/' + result.username} target="_blank" rel="noreferrer">
            @{result.username}
          </a>
        </p>
      )}
      {result && (
        <button
          type="button"
          onClick={() => {
            setResult(undefined);
            setAttempt((n) => n + 1);
          }}
        >
          {ru ? 'Проверить ещё раз' : 'Check again'}
        </button>
      )}
    </div>
  );
}
export function Automations({ owner }: { owner: string }) {
  const ru = useLocale() === 'ru';
  const t = (ruText: string, en: string) => (ru ? ruText : en);
  const [data, setData] = useState<Data>(),
    [rule, setRule] = useState<Rule>(),
    [id, setId] = useState<string>(),
    [dialogs, setDialogs] = useState<Dialog[]>([]),
    [error, setError] = useState(false),
    [busy, setBusy] = useState(false),
    [reload, setReload] = useState(0),
    [sample, setSample] = useState(''),
    [sampleId, setSampleId] = useState('');
  const [preview, setPreview] = useState(false);
  const editor = useRef<HTMLFormElement>(null);
  const [submitted, setSubmitted] = useState(false);
  const [remote, setRemote] = useState<{ field: string; result?: BotStatus }>();
  const parsed = rule && ruleSchema.safeParse(rule);
  const invalidFields =
    parsed && !parsed.success
      ? parsed.error.issues.map((issue) => issue.path.slice(0, issue.path[0] === 'actions' ? 3 : 1).join('.'))
      : [];
  const issues = new Set(submitted ? invalidFields : []);
  if (remote && !remote.result) issues.add(remote.field);
  function field(key: string) {
    return controlProps(key, issues.has(key));
  }
  function hint(key: string, ruText: string, en: string) {
    return (
      issues.has(key) && (
        <span className={form.issue} id={'issue-' + key}>
          {t(ruText, en)}
        </span>
      )
    );
  }
  function focusField(key: string) {
    requestAnimationFrame(() =>
      editor.current?.querySelector<HTMLElement>('[data-field="' + CSS.escape(key) + '"]')?.focus(),
    );
  }
  function resetValidation() {
    setSubmitted(false);
    setRemote(undefined);
  }
  const account = rule?.account;
  useEffect(() => {
    const c = new AbortController();
    read<Data>(endpoint, c.signal)
      .then(setData)
      .catch(() => {
        if (!c.signal.aborted) setError(true);
      });
    return () => c.abort();
  }, [reload]);
  useEffect(() => {
    const c = new AbortController();
    if (account)
      read<{ dialogs: Dialog[] }>(endpoint + '?account=' + encodeURIComponent(account), c.signal)
        .then((d) => setDialogs(d.dialogs))
        .catch(() => {
          if (!c.signal.aborted) setError(true);
        });
    return () => c.abort();
  }, [account, reload]);
  function patch(values: Partial<Rule>) {
    setRemote(undefined);
    setRule((r) => r && { ...r, ...values });
  }
  const reply = t('Ответить', 'Reply'),
    notify = t('Оповестить через бота', 'Notify via bot'),
    send = t('Опубликовать сообщение', 'Publish message');
  const kinds = { reply, notify, send };
  const labels = {
    all: t('Все группы и ЛС', 'All groups and DMs'),
    private: t('Только ЛС', 'DMs only'),
    group: t('Только группы', 'Groups only'),
    selected: t('Выбранные переписки', 'Selected conversations'),
  };
  const triggers = {
    message: t('Входящее сообщение', 'Incoming message'),
    post: t('Пост в канале', 'Channel post'),
    schedule: t('По расписанию', 'Schedule'),
  };
  function create() {
    resetValidation();
    setId(undefined);
    setError(false);
    setSampleId('');
    setSample('');
    setDialogs([]);
    setRule({
      name: '',
      account: data?.accounts[0]?.telegramId || '',
      enabled: true,
      trigger: 'message',
      scope: 'all',
      include: [],
      exclude: [],
      keywords: '',
      whole: false,
      time: '09:00',
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      weekdays: false,
      actions: [{ kind: 'reply', target: '', text: '' }],
    });
  }
  async function mutate(command: { op: 'save' | 'delete' | 'pause'; id?: string; rule?: Rule }) {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...command, owner }),
      });
      if (res.status === 422 && command.rule) {
        const problem = await res.json();
        if (typeof problem.field === 'string') {
          setRule(command.rule);
          setId(command.id);
          setSubmitted(true);
          setRemote({
            field: problem.field,
            result: problem.status ? { status: problem.status, username: problem.username } : undefined,
          });
          focusField(problem.field);
          return;
        }
      }
      if (!res.ok) throw Error();
      setRule(undefined);
      setReload((x) => x + 1);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  const kindsForRule = dialogs.filter((d) =>
    rule?.trigger === 'post'
      ? d.kind === 'post'
      : d.kind !== 'post' && (!['private', 'group'].includes(rule?.scope || '') || d.kind === rule?.scope),
  );
  const source = dialogs.find((d) => d.id === sampleId);
  const zone = rule && ruleSchema.shape.zone.safeParse(rule.zone).success ? rule.zone : 'UTC';
  const next =
    preview && rule?.trigger === 'schedule' && rule.time
      ? nextScheduledTime(new Date(), rule.time, zone, rule.weekdays)
      : undefined;
  const now = next ?? localTime(new Date(), zone);
  const values: Record<string, string> = {
    'now()': now.time,
    'date()': now.date,
    ...(rule?.trigger === 'schedule'
      ? {}
      : {
          'message.text': sample,
          'sender.name': t('Автор', 'Sender'),
          'chat.title': source?.name || 'Telegram',
          'message.link': '',
        }),
  };
  return (
    <section className={styles.card}>
      <h2>{t('Автоматизации', 'Automations')}</h2>
      {error && (
        <p role="alert">
          {t(
            'Не удалось выполнить запрос. Проверьте подключение аккаунта.',
            'Request failed. Check the account connection.',
          )}{' '}
          <button
            onClick={() => {
              setError(false);
              setReload((x) => x + 1);
            }}
          >
            {t('Повторить', 'Retry')}
          </button>
        </p>
      )}
      {!data && !error && <p>{t('Загрузка…', 'Loading…')}</p>}
      {data && !rule && (
        <>
          <div className={styles.actions}>
            {data.accounts.length ? (
              <button className={styles.primary} onClick={create}>
                {t('Создать сценарий', 'Create rule')}
              </button>
            ) : (
              <PageLink href="/profile/social">{t('Подключить Telegram', 'Connect Telegram')}</PageLink>
            )}
          </div>
          {data.rules.map((r) => (
            <article key={r.id} className={form.item}>
              <strong>{r.name}</strong>
              <p>
                {triggers[r.trigger]} ·{' '}
                {r.trigger === 'schedule'
                  ? r.time + ' ' + r.zone
                  : r.trigger === 'post' && r.scope === 'all'
                    ? t('Все каналы', 'All channels')
                    : labels[r.scope]}{' '}
                · {r.enabled ? t('Включён', 'Active') : t('На паузе', 'Paused')}
              </p>
              <div className={styles.actions}>
                <button
                  className={styles.button}
                  onClick={() => {
                    resetValidation();
                    setId(r.id);
                    setRule(r);
                    setDialogs([]);
                    setSampleId('');
                  }}
                >
                  {t('Изменить', 'Edit')}
                </button>
                <button
                  disabled={busy}
                  className={styles.button}
                  onClick={() =>
                    mutate(
                      r.enabled ? { op: 'pause', id: r.id } : { op: 'save', id: r.id, rule: { ...r, enabled: true } },
                    )
                  }
                >
                  {r.enabled ? t('Приостановить', 'Pause') : t('Включить', 'Enable')}
                </button>
                <button
                  disabled={busy}
                  className={styles.danger}
                  onClick={() => {
                    if (window.confirm(t('Удалить сценарий?', 'Delete rule?'))) void mutate({ op: 'delete', id: r.id });
                  }}
                >
                  {t('Удалить', 'Delete')}
                </button>
              </div>
            </article>
          ))}
          {!!data.history.length && (
            <details>
              <summary>{t('Последние запуски', 'Recent runs')}</summary>
              {data.history.map((h, i) => (
                <p key={i}>
                  {new Date(h.created).toLocaleString(ru ? 'ru' : 'en')} · {data.rules.find((r) => r.id === h.id)?.name}{' '}
                  · #{h.action + 1} ·{' '}
                  {h.status === 'ok'
                    ? t('Отправлено', 'Sent')
                    : h.status === 'error'
                      ? t('Ошибка', 'Failed')
                      : t('Ожидает подтверждения', 'Pending')}
                </p>
              ))}
            </details>
          )}
        </>
      )}
      {rule && data && (
        <form
          ref={editor}
          noValidate
          inert={busy}
          aria-busy={busy}
          className={form.editor}
          onSubmit={(e) => {
            e.preventDefault();
            setSubmitted(true);
            const invalid = new Set(invalidFields);
            for (const status of e.currentTarget.querySelectorAll<HTMLElement>('[data-recipient-field]')) {
              if (status.dataset.status !== 'ready') invalid.add(status.dataset.recipientField!);
            }
            for (const control of e.currentTarget.querySelectorAll<HTMLElement>('[data-field]')) {
              if (invalid.has(control.dataset.field!)) {
                focusField(control.dataset.field!);
                return;
              }
            }
            if (parsed?.success && !busy) void mutate({ op: 'save', id, rule: parsed.data });
          }}
        >
          <label>
            {t('Название сценария', 'Rule name')}
            <input
              {...field('name')}
              required
              maxLength={100}
              value={rule.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
            {hint('name', 'Введите название сценария (до 100 символов).', 'Enter a rule name (up to 100 characters).')}
          </label>
          <label>
            {t('Аккаунт Telegram', 'Telegram account')}
            <select
              {...field('account')}
              value={rule.account}
              onChange={(e) => {
                setDialogs([]);
                setSampleId('');
                patch({
                  account: e.target.value,
                  include: [],
                  exclude: [],
                  actions: rule.actions.map((a) => ({ ...a, target: '', recipient: undefined })),
                });
              }}
            >
              {data.accounts.map((a) => (
                <option key={a.telegramId} value={a.telegramId}>
                  {a.name}
                </option>
              ))}
            </select>
            {hint('account', 'Выберите подключённый аккаунт Telegram.', 'Select a connected Telegram account.')}
          </label>
          <label>
            {t('Когда запускать', 'Trigger')}
            <select
              value={rule.trigger}
              onChange={(e) => {
                const trigger = e.target.value as Rule['trigger'];
                patch({
                  trigger,
                  time: ruleSchema.shape.time.safeParse(rule.time).success ? rule.time : '09:00',
                  zone: ruleSchema.shape.zone.safeParse(rule.zone).success
                    ? rule.zone
                    : Intl.DateTimeFormat().resolvedOptions().timeZone,
                  scope: 'all',
                  include: [],
                  exclude: [],
                  actions: rule.actions.map((a) =>
                    trigger === 'schedule' && a.kind === 'reply' ? { ...a, kind: 'send' } : a,
                  ),
                });
              }}
            >
              {Object.entries(triggers).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          {rule.trigger === 'schedule' ? (
            <>
              <label>
                {t('Время', 'Time')}
                <input
                  {...field('time')}
                  required
                  type="time"
                  value={rule.time}
                  onChange={(e) => patch({ time: e.target.value })}
                />
                {hint('time', 'Укажите время запуска.', 'Enter the scheduled time.')}
              </label>
              <label>
                {t('Часовой пояс', 'Time zone')}
                <input
                  {...field('zone')}
                  required
                  value={rule.zone}
                  onChange={(e) => patch({ zone: e.target.value })}
                />
                {hint(
                  'zone',
                  'Укажите часовой пояс, например Asia/Shanghai.',
                  'Enter a time zone such as Asia/Shanghai.',
                )}
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={rule.weekdays}
                  onChange={(e) => patch({ weekdays: e.target.checked })}
                />
                {t('Только по будням', 'Weekdays only')}
              </label>
            </>
          ) : (
            <>
              <label>
                {t('Откуда принимать сообщения', 'Source conversations')}
                <select value={rule.scope} onChange={(e) => patch({ scope: e.target.value as Rule['scope'] })}>
                  {Object.entries(labels)
                    .filter(([v]) => rule.trigger === 'message' || ['all', 'selected'].includes(v))
                    .map(([v, l]) => (
                      <option key={v} value={v}>
                        {rule.trigger === 'post' && v === 'all' ? t('Все каналы', 'All channels') : l}
                      </option>
                    ))}
                </select>
              </label>
              {(['include', 'exclude'] as const)
                .filter((k) => k === 'exclude' || rule.scope === 'selected')
                .map((k) => (
                  <div key={k}>
                    <DialogPicker
                      field={field(k)}
                      label={
                        k === 'include'
                          ? t('Выбрать переписки', 'Select conversations')
                          : t('Исключить переписки', 'Exclude conversations')
                      }
                      multiple
                      items={kindsForRule}
                      selected={rule[k]}
                      onChange={(ids) => patch({ [k]: ids })}
                    />
                    {hint(
                      k,
                      rule[k].length ? 'Выберите не более 1000 переписок.' : 'Выберите хотя бы одну переписку.',
                      rule[k].length ? 'Select at most 1000 conversations.' : 'Select at least one conversation.',
                    )}
                  </div>
                ))}
              <label>
                {t('Ключевые фразы через запятую', 'Keywords separated by commas')}
                <input
                  {...field('keywords')}
                  value={rule.keywords}
                  placeholder={t('Пусто — любое сообщение', 'Leave empty to match any message')}
                  onChange={(e) => patch({ keywords: e.target.value })}
                />
                {hint('keywords', 'Сократите ключевые фразы до 2000 символов.', 'Limit keywords to 2000 characters.')}
              </label>
              <label>
                <input type="checkbox" checked={rule.whole} onChange={(e) => patch({ whole: e.target.checked })} />
                {t('Только целые слова', 'Whole words only')}
              </label>
            </>
          )}
          {rule.actions.map((a, i) => {
            const change = (v: Partial<typeof a>) =>
              patch({ actions: rule.actions.map((old, j) => (j === i ? { ...old, ...v } : old)) });
            return (
              <fieldset key={i}>
                <legend>
                  {t('Действие', 'Action')} {i + 1}
                </legend>
                <select
                  {...field(`actions.${i}.kind`)}
                  aria-label={t('Тип действия', 'Action type')}
                  value={a.kind}
                  onChange={(e) => change({ kind: e.target.value as typeof a.kind, target: '', recipient: undefined })}
                >
                  {Object.entries(kinds)
                    .filter(([k]) => rule.trigger !== 'schedule' || k !== 'reply')
                    .map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                </select>
                {hint(`actions.${i}.kind`, 'Выберите действие для расписания.', 'Choose a scheduled action.')}
                {a.kind === 'send' && (
                  <DialogPicker
                    field={field(`actions.${i}.target`)}
                    label={t('Куда отправить', 'Destination')}
                    items={dialogs}
                    selected={[a.target]}
                    onChange={([target]) => change({ target })}
                  />
                )}
                {hint(`actions.${i}.target`, 'Выберите переписку для отправки.', 'Select a destination conversation.')}
                {a.kind === 'notify' && (
                  <>
                    <DialogPicker
                      field={{
                        ...field(`actions.${i}.recipient`),
                        'aria-describedby': `status-actions.${i}.recipient`,
                      }}
                      label={t('Кого оповестить', 'Recipient')}
                      items={[
                        dialogs.find((d) => d.id === rule.account) ?? {
                          id: rule.account,
                          name: data.accounts.find((x) => x.telegramId === rule.account)?.name || rule.account,
                          kind: 'private',
                        },
                        ...dialogs.filter((d) => d.kind === 'private' && !d.bot && d.id !== rule.account),
                      ]}
                      selected={[a.recipient || rule.account]}
                      onChange={([recipient]) => change({ recipient })}
                    />
                    <RecipientStatus
                      field={`actions.${i}.recipient`}
                      initial={remote?.field === `actions.${i}.recipient` ? remote.result : undefined}
                      key={
                        rule.account +
                        ':' +
                        a.recipient +
                        ':' +
                        (remote?.field === `actions.${i}.recipient` ? remote.result?.status : '')
                      }
                      account={rule.account}
                      recipient={a.recipient || rule.account}
                    />
                  </>
                )}
                <label>
                  {t('Текст сообщения', 'Message text')}
                  <textarea
                    {...field(`actions.${i}.text`)}
                    required
                    maxLength={4096}
                    value={a.text}
                    onChange={(e) => change({ text: e.target.value })}
                  />
                  {hint(
                    `actions.${i}.text`,
                    'Введите текст сообщения (до 4096 символов).',
                    'Enter a message (up to 4096 characters).',
                  )}
                </label>
                <div className={styles.actions}>
                  {Object.keys(values).map((k) => (
                    <button type="button" key={k} onClick={() => change({ text: a.text + '[' + k + ']' })}>
                      {'[' + k + ']'}
                    </button>
                  ))}
                </div>
                {rule.actions.length > 1 && (
                  <button type="button" onClick={() => patch({ actions: rule.actions.filter((_, j) => j !== i) })}>
                    {t('Убрать действие', 'Remove action')}
                  </button>
                )}
              </fieldset>
            );
          })}
          {rule.actions.length < 10 && (
            <button
              className={styles.button}
              type="button"
              onClick={() => patch({ actions: [...rule.actions, { kind: 'notify', target: '', text: '[date()]' }] })}
            >
              {t('Добавить действие', 'Add action')}
            </button>
          )}
          <details onToggle={(e) => setPreview(e.currentTarget.open)}>
            <summary>{t('Предпросмотр', 'Preview')}</summary>
            {next && (
              <p>
                {t('Ближайшая отправка', 'Next delivery')} · {next.date} {next.time} ({zone})
              </p>
            )}
            {rule.trigger !== 'schedule' && (
              <>
                <DialogPicker
                  label={t('Пример переписки', 'Sample conversation')}
                  items={dialogs}
                  selected={[sampleId]}
                  onChange={([target]) => setSampleId(target || '')}
                />

                <label>
                  {t('Пример сообщения', 'Sample message')}
                  <input value={sample} onChange={(e) => setSample(e.target.value)} />
                </label>
              </>
            )}
            {rule.trigger === 'schedule' || (source && matches(rule, source.kind, source.id, sample)) ? (
              rule.actions.map((a, i) => (
                <p key={i}>
                  {kinds[a.kind]} · {renderText(a.text, values)}
                </p>
              ))
            ) : (
              <p>{t('Нет совпадения', 'No match')}</p>
            )}
          </details>
          <div className={styles.actions}>
            <button className={styles.primary} disabled={busy}>
              {busy ? t('Сохраняем…', 'Saving…') : t('Сохранить', 'Save')}
            </button>
            <button type="button" className={styles.button} onClick={() => setRule(undefined)}>
              {t('Отмена', 'Cancel')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
