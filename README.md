# Next Template

Переиспользуемый стартовый шаблон Next.js (App Router). Копируйте репозиторий в новый проект и замените имя, тексты и иконку.

## Стек

| Задача          | Инструмент                                              |
| --------------- | ------------------------------------------------------- |
| Фреймворк       | Next.js 16 (App Router, Turbopack, Cache Components)    |
| Язык            | TypeScript 6 (strict)                                   |
| Стили           | CSS Modules + CSS-переменные в `src/app/globals.css`    |
| Мультиязычность | next-intl, словари в `messages/*.json`                  |
| Валидация env   | zod                                                     |
| Качество кода   | ESLint (flat config) + Prettier                         |
| Git-хуки        | husky + lint-staged + commitlint (Conventional Commits) |
| Тесты           | Vitest + Testing Library                                |
| PWA             | свой service worker, stale-while-revalidate             |
| Иконки          | один PNG, размеры режутся по запросу через sharp        |
| CI              | GitHub Actions: typecheck, lint, format, test, build    |

ESLint остаётся на 9.x, а TypeScript на 6.0: `eslint-config-next` и `typescript-eslint` пока не поддерживают ESLint 10 и TypeScript 7.

## Быстрый старт

```bash
nvm use            # Node 22 из .nvmrc
npm install        # заодно установит git-хуки husky
cp .env.example .env.local
npm run dev        # http://localhost:3000
```

## Новый проект из шаблона

1. Скопируйте репозиторий (GitHub «Use this template» или просто clone).
2. Замените `src/shared/assets/app-icon-solid.png` (вкладка и шапка) и `src/shared/assets/app-icon.png` (квадратные иконки: `/icon/192`, `/apple-icon`).
3. Поменяйте `NEXT_PUBLIC_APP_NAME` в `.env.local` и строки в `messages/ru.json`, `messages/en.json`.
4. При необходимости переименуйте пакет в `package.json`.

## Скрипты

| Команда             | Что делает                                   |
| ------------------- | -------------------------------------------- |
| `npm run dev`       | dev-сервер                                   |
| `npm run build`     | production-сборка и файл sha256 статики      |
| `npm run start`     | запуск собранного приложения                 |
| `npm run lint`      | ESLint без предупреждений                    |
| `npm run format`    | форматирование Prettier                      |
| `npm run typecheck` | генерация типов роутов и проверка TypeScript |
| `npm test`          | тесты Vitest                                 |
| `npm run check`     | всё сразу, как в CI (кроме сборки)           |

## Структура

```
messages/                 словари: ru.json, en.json
public/sw.js              service worker (SWR + сверка sha256)
scripts/                  пост-сборка: generate-asset-hashes.ts
src/
  app/[locale]/           роуты; приложение живёт внутри сегмента локали
  app/global-error.tsx    сбой корневого layout, без next-intl
  app/health/             GET /health для проверки живости
  app/icon/[size]/        PNG нужного размера из одного исходника
  i18n/                   next-intl: routing, request, navigation
  instrumentation.ts      серверные ошибки в reportError
  shared/lib/local-state  IndexedDB: локальная копия, затем сервер
  shared/                 ui, config, lib, assets
  pwa/                    регистрация SW, diff хешей, генерация манифеста
  proxy.ts                только локаль (без auth)
```

По умолчанию любой компонент серверный. `'use client'` ставим только там, где нужны состояние, эффекты или браузерные API.

## Переводы

Подключены русский (локаль по умолчанию) и английский. В адресе всегда есть префикс: `/ru/...` или `/en/...`. Корень `/` и любой путь без префикса не открывают страницу: proxy перенаправляет на локаль.

Локаль для такого редиректа выбирается так:

1. cookie `NEXT_LOCALE`, если язык уже переключали в шапке;
2. язык браузера (`Accept-Language`);
3. русский, если язык браузера не `ru` и не `en`.

Чтобы добавить язык:

1. Скопируйте `messages/ru.json` в `messages/<locale>.json` и переведите значения.
2. Добавьте локаль в `src/i18n/routing.ts`.

Ключи типизированы по `messages/ru.json`. Для ссылок используйте `Link` / `useRouter` из `@/i18n/navigation`.

## Локальный стейт

Состояние, которое появится в приложении, читается сначала из IndexedDB (`template-state`), затем с сервера. Пока сеть не ответила, на экране локальная копия. Успешный ответ сервера перезаписывает IndexedDB. Ошибка сети локальную копию не стирает. Запись тоже сначала попадает в IndexedDB.

```tsx
const { value, pending, error, save } = useLocalFirst('profile', fetchProfile, {
  pushRemote: saveProfile,
});
```

Хук — `useLocalFirst` из `@/shared/lib/local-state`. База отдельная от IndexedDB service worker (`template-asset-hashes`).

## Ошибки

`src/app/[locale]/error.tsx` ловит сбой страницы и показывает кнопку повтора. `src/app/global-error.tsx` ловит сбой корневого layout: свои `<html>` и `<body>`, без next-intl, потому что провайдер локали к этому моменту мог упасть. Текст там на двух языках.

Оба экрана и серверный `onRequestError` в `src/instrumentation.ts` пишут одну строку JSON через `reportError` (`src/shared/lib/report-error.ts`): сообщение, `digest` и путь. На экране виден только `digest` — по нему строка находится в логах. Текст исключения пользователю не показывается. Query и заголовки запроса в лог не попадают. Стек пишется только на сервере.

Подключить внешний сборщик ошибок можно внутри `reportError`, не меняя границы и `instrumentation.ts`.

`GET /health` отвечает `{ "status": "ok" }` с `Cache-Control: no-store`. Адрес без префикса локали. Service worker его не кэширует.

## PWA и обновление кэша

Service worker регистрируется только в production (`next start` после `next build`).

- HTML, CSS и JS отдаются из Cache Storage сразу, параллельно запрашивается сеть, ответ пишется в кэш. Следующее открытие показывает новую версию. Текущая вкладка не перезагружается.
- После сборки `scripts/generate-asset-hashes.ts` пишет `.next/asset-hashes.json` — sha256 каждого файла из `.next/static` и `public/` (кроме `sw.js` и source map).
- SW каждый раз запрашивает `/asset-hashes.json` с `Cache-Control: no-store`, сравнивает с IndexedDB и докачивает пути с другим хешем.

В `npm run dev` воркер выключен, чтобы не ломать HMR.

## Иконка

Два исходника:

- `src/shared/assets/app-icon-solid.png` — прозрачный знак. Он стоит на вкладке браузера и в шапке сайта, без квадрата и фона.
- `src/shared/assets/app-icon.png` — квадратные иконки PWA. Знак по центру на белом и занимает около 70% холста.

| URL           | Размер                    |
| ------------- | ------------------------- |
| `/icon`       | 32×32, favicon            |
| `/apple-icon` | 180×180                   |
| `/icon/192`   | любой размер из allowlist |

Неизвестный размер (например `/icon/13`) отвечает 400.

## Коммиты

Сообщения проверяет commitlint по [Conventional Commits](https://www.conventionalcommits.org/ru/):

```
feat: добавить страницу профиля
fix(pwa): не кэшировать asset-hashes.json
chore: обновить зависимости
```

Перед коммитом lint-staged прогоняет ESLint и Prettier по изменённым файлам.
