import { useLocale } from 'next-intl';

const labels = {
  loading: ['Загрузка…', 'Loading…'],
  saving: ['Сохранение…', 'Saving…'],
  processing: ['Обработка запроса…', 'Processing request…'],
  uploading: ['Загрузка файла', 'Uploading file'],
};

export function RequestProgress({ kind = 'loading', percent }: { kind?: keyof typeof labels; percent?: number }) {
  const label = labels[kind][useLocale() === 'ru' ? 0 : 1];
  return <span className="request-spinner" role="progressbar" aria-label={label} aria-valuenow={percent} />;
}
