# Social Media Orchestrator

Веб-интерфейс на Next.js: публикации и входящие сообщения подключённых аккаунтов собираются в одном месте.

Проект построен на [`HUAYUN-vision/nextjs-template`](https://github.com/HUAYUN-vision/nextjs-template).

## Стек

| Задача          | Инструмент                                                |
| --------------- | --------------------------------------------------------- |
| Фреймворк       | Next.js 16 (App Router, Turbopack, Cache Components)      |
| Язык            | TypeScript 6 (strict)                                     |
| Стили           | CSS Modules + CSS-переменные в `src/app/globals.css`      |
| Мультиязычность | next-intl, словари в `messages/*.json`                    |
| Валидация env   | zod                                                       |
| Качество кода   | ESLint (flat config) + Prettier                           |
| Git-хуки        | husky + lint-staged + commitlint (Conventional Commits)   |
| Тесты           | Vitest + Testing Library                                  |
| PWA             | свой service worker, stale-while-revalidate               |
| Иконки          | один PNG, размеры режутся по запросу через sharp          |
| CI              | GitHub Actions: typecheck, lint, format, test, build      |
| Образ           | Docker (`output: 'standalone'`), Trivy, публикация в GHCR |

ESLint остаётся на 9.x, а TypeScript на 6.0: `eslint-config-next` и `typescript-eslint` пока не поддерживают ESLint 10 и TypeScript 7.

## Быстрый старт

```bash
nvm use            # Node 22 из .nvmrc
npm install        # заодно установит git-хуки husky
cp .env.example .env.local
npm run dev        # http://localhost:3000
```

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

## Образ

```bash
docker build -t social-media-orchestrator-frontend .
docker run --rm -p 3000:3000 social-media-orchestrator-frontend
```

Сервер слушает порт 3000 (`PORT`). Проверка живости — `GET /health`.

В образ попадает standalone-сборка Next.js: `node server.js`, каталог `public/`, статика `.next/static`, файл `.next/asset-hashes.json` и исходники иконок. `next start` локально по-прежнему читает `.next/` в корне проекта.

Push в `main` с коммитом `feat`, `fix` или `perf` поднимает версию в `package.json`, ставит тег и создаёт GitHub Release ([`version.yml`](https://github.com/HUAYUN-vision/ci-cd-workflows/blob/v1/.github/workflows/version.yml)). В тот же запуск публикуется образ `ghcr.io/huayun-vision/social-media-orchestrator-frontend` с тегами `latest` и `X.Y.Z`. Это один digest. Предыдущие версии пакета в GHCR удаляются, остаётся последний образ. На pull request образ не собирается: проверяются типы, линт, тесты и `npm run build`.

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

| URL                        | Размер                          |
| -------------------------- | ------------------------------- |
| `/icon`                    | 32×32, favicon                  |
| `/apple-icon`              | 180×180                         |
| `/apple-touch-icon/167`    | 60, 76, 120, 152, 167, 180      |
| `/apple-startup/1170x2532` | PNG экрана запуска iOS          |
| `/icon/192`                | любой размер из allowlist       |
| `/logo.jpg`                | 1200×1200 JPEG, карточка ссылки |

Неизвестный размер (например `/icon/13` или `/apple-startup/10x10`) отвечает 400.

На домашнем экране iOS в `<head>` есть `apple-touch-icon` для 60, 76, 120, 152, 167 и 180. Пока PWA открывается с иконки, Safari показывает `apple-touch-startup-image`: отдельный PNG под каждый iPhone и iPad, в портрете и в ландшафте. Картинка другого размера не подходит, и тогда вместо логотипа белый экран. Вместе с тегами стоит `apple-mobile-web-app-capable`, его читают iOS до Safari 17.

`/logo.jpg` — тот же знак, что у квадратных иконок, на белом фоне. В `<head>` страницы он стоит как `og:image` и `twitter:image` (`twitter:card` = `summary`). Адрес картинки абсолютный: его забирают Facebook, WhatsApp, Telegram, X, LinkedIn, VK, Discord, Slack и iMessage. По умолчанию origin берётся из `Host` и `X-Forwarded-Proto`. Если публичный адрес другой, задайте `SITE_URL` при запуске сервера (см. `.env.example`). Переменная не `NEXT_PUBLIC_*`: один собранный образ можно открыть на разных доменах.

## Коммиты

Сообщения проверяет commitlint по [Conventional Commits](https://www.conventionalcommits.org/ru/):

```
feat: добавить страницу профиля
fix(pwa): не кэшировать asset-hashes.json
chore: обновить зависимости
```

Перед коммитом lint-staged прогоняет ESLint и Prettier по изменённым файлам.
