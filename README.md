# Next Template

Переиспользуемый стартовый шаблон Next.js (App Router). Новый проект клонируется вместе с историей шаблона, чтобы обновления вливались обычным `git merge`. Как это сделать — в разделе «Использование как шаблона».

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

## Использование как шаблона

> Не используйте кнопку **Use this template** на GitHub. Она создаёт репозиторий без общей истории с шаблоном, и подтягивать обновления потом придётся через `--allow-unrelated-histories` с конфликтами почти во всех файлах. Клонируйте шаблон с историей, тогда обновления вливаются обычным `git merge`.

### Старт нового проекта

```bash
# 1. Создайте пустой репозиторий на GitHub (без README и .gitignore), например HUAYUN-vision/my-app

# 2. Клон шаблона с историей
git clone https://github.com/HUAYUN-vision/nextjs-template.git my-app
cd my-app

# 3. Шаблон становится remote "template", origin указывает на новый репозиторий
git remote rename origin template
git remote add origin https://github.com/HUAYUN-vision/my-app.git

# 4. Не тянуть теги шаблона
git config remote.template.tagOpt --no-tags
git tag -l | xargs git tag -d

# 5. Настройка под проект (см. ниже), затем
git commit -am "chore: init my-app from nextjs-template"
git push -u origin main
```

Дальше обычный быстрый старт: `nvm use`, `npm install`, `cp .env.example .env.local`.

**Почему без тегов.** Теги шаблона — его собственная история версий. Если они попадут в проект, `git describe` и страница Releases на GitHub покажут чужие версии. У нового репозитория пространство тегов должно быть пустым.

Что поменять в новом проекте:

1. `package.json`: `name` и `"version": "0.0.0"`.
2. `README.md` и `.env.example`.
3. `NEXT_PUBLIC_APP_NAME`: значение в `.env.example` и дефолт в `src/shared/config/env.ts`. Строки интерфейса — в `messages/ru.json` и `messages/en.json`.
4. Иконки: `src/shared/assets/app-icon-solid.png` (вкладка и шапка, без квадрата) и `src/shared/assets/app-icon.png` (квадратные иконки `/icon`, `/apple-icon`, `/icon/192`).
5. Новые переменные окружения добавляйте в `src/shared/config/env.ts` и `.env.example`. `NEXT_PUBLIC_*` читаются явно: они вшиваются в клиентский бандл при сборке.
6. Имена Cache Storage и IndexedDB с префиксом `template-` на своём origin ни с чем не пересекаются, их можно оставить — так проще вливать обновления `public/sw.js`. Если на одном origin окажутся два приложения из этого шаблона, переименуйте `template-pages`, `template-static`, `template-runtime` и `template-asset-hashes` в `public/sw.js`, и `template-state` в `src/shared/lib/local-state/indexed-db.ts`.

### Как подтягивать изменения из шаблона

```bash
git fetch template
git checkout -b chore/sync-template
git merge template/main
# разрешить конфликты, затем:
npm install          # пересобрать lock, если конфликтовал package-lock.json
npm run check && npm run build
git push -u origin chore/sync-template   # и открыть PR
```

Заголовок PR: `chore: sync with nextjs-template`.

Типичные конфликты:

- **`package.json` → `name`, `version`**: оставляйте значения проекта.
- **`package-lock.json`**: не правьте руками. Возьмите любую сторону и выполните `npm install`.
- **Зависимости**: берите более новую версию.
- **`README.md`, `messages/*.json`, `.env.example`, иконки**: оставляйте тексты и картинки проекта.
- **Имена кэшей** в `public/sw.js` и `src/shared/lib/local-state/indexed-db.ts`: если вы их переименовали, оставляйте имена проекта.

### Как уменьшить число конфликтов

- Держите общее в шаблоне, а специфичное для проекта — в отдельных файлах: страницы в `src/app/[locale]/`, новые компоненты в `src/shared/ui/`, свои ключи в `messages/`. Чем реже проект меняет шаблонные файлы, тем проще мердж.
- Шаблонные файлы, которые лучше не править в проекте без нужды: `eslint.config.mjs`, `tsconfig.json`, `next.config.ts`, `.github/workflows/ci.yml`, `src/proxy.ts`, `src/instrumentation.ts`, `src/shared/config/security-headers.ts`, `public/sw.js`, `src/pwa/`, `scripts/generate-asset-hashes.ts`.
- Синхронизируйтесь регулярно: несколько мелких мерджей проще одного большого.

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
