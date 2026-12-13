# План: nextjs-template

Статус: **фазы 0–9 сделаны.** Осталась часть ручной проверки PWA (офлайн, цикл «старая → новая вкладка», Lighthouse, home screen).

Переиспользуемый стартовый шаблон. Берём из [Passimx/Pxbit](https://github.com/Passimx/Pxbit) стек, i18n, качество кода и каркас `app/[locale]`. Домен Pxbit (auth, Redux, кошелёк, моки API) не копируем.

В текущем Pxbit нет PWA и нет ресайза иконки на лету — там лежит только `src/app/favicon.ico`. Иконки и офлайн-кэш делаем в этом шаблоне с нуля.

---

## Решения (зафиксированы)

| Тема        | Решение                                                                                                                                                   |     |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| Next        | Оставить 16.5.x из текущего проекта (`cacheComponents`, `partialPrefetching`, `reactCompiler`, `experimental.agentFeedback`)                              | [x] |
| TypeScript  | 6.x strict, флаги как в Pxbit: `noUncheckedIndexedAccess`, `noImplicitOverride`, `forceConsistentCasingInFileNames`, `allowJs: false`, `target: ES2022`   | [x] |
| ESLint      | 9.x + `eslint-config-next` + `eslint-config-prettier`. ESLint 10 не берём: `typescript-eslint` / `eslint-config-next` его ещё не тянут (см. README Pxbit) | [x] |
| Стили       | CSS Modules + токены в `src/app/globals.css`. Без Tailwind.                                                                                               | [x] |
| i18n        | `next-intl`, словари `messages/*.json`. Локали: `ru` (default) и `en`. `localePrefix: 'always'`. `localeDetection: true` (`/` → `/ru` или `/en`)          | [x] |
| env         | zod-схема в `src/shared/config/env.ts`, `.env.example`                                                                                                    | [x] |
| Хуки        | husky + lint-staged + commitlint (Conventional Commits)                                                                                                   | [x] |
| Тесты       | Vitest + Testing Library, как в Pxbit — каркас сразу, чтобы новые проекты не настраивали это заново                                                       | [x] |
| CI          | GitHub Actions: typecheck, lint, format, test, build                                                                                                      | [x] |
| Node        | `.nvmrc` → 22, `engines.node >= 22.12.0`                                                                                                                  | [x] |
| Архитектура | `app` + `i18n` + `shared` + `pwa`. Пустые FSD-слои `entities/features/widgets` и Redux не кладём                                                          | [x] |
| Сервер      | Node (`next start`), не `output: 'export'`. Нужен runtime для ресайза иконки и раздачи `asset-hashes.json`                                                | [x] |
| PWA         | Свой service worker. Serwist не используем: нужна своя схема SWR + sha256-манифест                                                                        | [x] |
| Обновление  | Текущая вкладка остаётся на закэшированной версии. Новые HTML/CSS/JS попадают в Cache Storage и видны при следующем открытии                              | [x] |
| SW в dev    | Выключен. Иначе кэш ломает HMR                                                                                                                            | [x] |
| Push        | Не делаем                                                                                                                                                 | [x] |
| Иконка      | Два исходника. PWA — `app-icon.png`, знак ~70% на белом. Вкладка и шапка — прозрачный `app-icon-solid.png`, без квадрата                                  | [x] |

---

## Целевая структура

Сделана. Отличия от черновика: хеши генерирует `scripts/generate-asset-hashes.ts` (через `tsx`), манифест отдаёт `src/app/asset-hashes.json/route.ts`, SWR живёт в `public/sw.js` (отдельного `strategy.ts` нет).

```
.nvmrc
.env.example
.editorconfig
.prettierrc.json
.prettierignore
commitlint.config.mjs
lint-staged.config.mjs
eslint.config.mjs
vitest.config.mts
vitest.setup.ts
messages/ru.json
messages/en.json
public/sw.js
scripts/generate-asset-hashes.ts
src/
  instrumentation-client.ts
  proxy.ts
  global.d.ts
  app/
    globals.css
    manifest.ts
    icon.tsx
    apple-icon.tsx
    icon/[size]/route.ts
    asset-hashes.json/route.ts
    [locale]/
      layout.tsx
      page.tsx
      page.module.css
      loading.tsx
      error.tsx
      not-found.tsx
      [...rest]/page.tsx
  i18n/
    routing.ts
    request.ts
    navigation.ts
    paths.ts
  shared/
    assets/app-icon.png
    config/env.ts
    lib/icon.ts
    ui/Container/
    ui/LocaleSwitcher/
  pwa/
    register.ts
    hashes.ts
    generateAssetHashes.ts
```

Корневого `src/app/layout.tsx` нет — как в Pxbit, корневой layout это `src/app/[locale]/layout.tsx` с `<html>` и `<body>`.

`'use client'` только там, где нужны состояние, эффекты или браузерные API (`error.tsx`, регистрация SW уже в `instrumentation-client.ts`).

---

## Фаза 0 — зачистка create-next-app

**Сделано.**

- [x] Удалены `src/app/page.tsx`, `src/app/page.module.css`, `src/app/layout.tsx`
- [x] Удалён `src/app/favicon.ico` (заменён кодогенерацией)
- [x] Удалены `public/next.svg`, `public/vercel.svg`, `public/globe.svg`, `public/file.svg`, `public/window.svg`
- [x] `AGENTS.md` оставлен
- [x] README переписан под шаблон

---

## Фаза 1 — тулчейн как в Pxbit

**Сделано.** `npm run check` проходит.

- [x] `tsconfig.json` — strict-флаги Pxbit, `paths: { "@/*": ["./src/*"] }`
- [x] зависимости: `next`, `react`, `react-dom`, `next-intl`, `zod`, `sharp`
- [x] dev: TypeScript 6, ESLint 9, prettier, husky, lint-staged, commitlint, vitest, testing-library, `tsx`
- [x] скрипты: `dev`, `build` (`next build && tsx scripts/generate-asset-hashes.ts`), `start`, `lint`, `format` / `format:check`, `typecheck`, `test`, `check`, `prepare`
- [x] `eslint.config.mjs` без FSD-ограничений на импорты
- [x] `.prettierrc.json`, `.prettierignore`, `.editorconfig`, `.nvmrc`, `commitlint.config.mjs`, `lint-staged.config.mjs`
- [x] `.husky/pre-commit`, `.husky/commit-msg`
- [x] `next.config.ts`: next-intl plugin, флаги Next, заголовки для `/sw.js`
- [x] `.gitignore`: `.env*` кроме `.env.example`; `public/sw.js` в репозитории

---

## Фаза 2 — i18n и каркас приложения

**Сделано.**

- [x] `src/i18n/routing.ts` — `locales: ['ru', 'en']`, `defaultLocale: 'ru'`. С фазы 8: `localePrefix: 'always'`, `localeDetection: true`
- [x] `src/i18n/request.ts` — locale из `next/root-params`
- [x] `src/i18n/navigation.ts`
- [x] `src/i18n/paths.ts`
- [x] `src/global.d.ts`
- [x] `src/proxy.ts` — только i18n. Matcher пропускает ещё `icon` и `apple-icon`, иначе next-intl уводил их на `/ru/icon/...`
- [x] `messages/ru.json` и `messages/en.json`
- [x] `src/app/[locale]/layout.tsx`
- [x] стартовая страница + `LocaleSwitcher`
- [x] `error.tsx` / `loading.tsx` / `not-found.tsx` / `[...rest]/page.tsx`
- [x] `src/shared/config/env.ts` с `NEXT_PUBLIC_APP_NAME`

---

## Фаза 3 — CSS-токены

**Сделано.**

- [x] `src/app/globals.css` по образцу Pxbit (`--color-*`, light/dark, system-ui)
- [x] `Container` как единственный базовый shared UI (плюс переключатель локали)

---

## Фаза 4 — одна иконка, размеры по запросу

**Сделано.**

- [x] `src/shared/assets/app-icon.png` 1024×1024
- [x] `src/shared/lib/icon.ts` — allowlist, `renderAppIcon` (белый фон, знак ~70%), `renderFavicon` из `app-icon-solid.png`, неизвестный размер → 400
- [x] `/icon` — favicon 32×32 из прозрачного знака (`icon.tsx` отдаёт `Response`, не сырой `Uint8Array`: production runtime Next 16.5 это требует)
- [x] `/apple-icon` — 180×180
- [x] `/icon/[size]` — PWA-размеры, `Cache-Control: public, max-age=86400, stale-while-revalidate=604800`
- [x] `src/app/manifest.ts` — иконки 192 (any) и 512 (maskable)
- [x] тест `src/shared/lib/icon.test.ts`

---

## Фаза 5 — PWA и stale-while-revalidate

**Сделано.**

Контракт:

1. Первое открытие: сеть, ответ кладётся в Cache Storage.
2. Повторное открытие: сразу ответ из кэша (HTML/CSS/JS).
3. Параллельно сеть: новый ответ записывается в кэш.
4. Следующее открытие показывает уже новую версию.
5. Текущую вкладку не перезагружаем (`skipWaiting` не форсируем reload).

- [x] `public/sw.js` — SWR, network-only для `/asset-hashes.json` и `/sw.js`, без кэша RSC и не-GET
- [x] `src/pwa/register.ts`
- [x] `src/instrumentation-client.ts` — регистрация только в production
- [x] кэши `template-pages`, `template-static`, `template-runtime`
- [x] `clients.claim()` без `location.reload()`

---

## Фаза 6 — sha256-манифест статики и самообновление

**Сделано.**

- [x] `src/pwa/generateAssetHashes.ts` + `scripts/generate-asset-hashes.ts` после `next build`
- [x] обход `.next/static` и `public/` (кроме `sw.js` и `*.map`)
- [x] запись `.next/asset-hashes.json`
- [x] `GET /asset-hashes.json` — `src/app/asset-hashes.json/route.ts`, `connection()` + `Cache-Control: no-store`, нет файла → 404 (`force-dynamic` с Cache Components нельзя)
- [x] IndexedDB `template-asset-hashes`, diff в `src/pwa/hashes.ts`, та же логика в `public/sw.js`
- [x] тесты diff и генерации хешей на фикстуре

HTML в манифест не кладём. Иконки `/icon/192` тоже нет — это динамический ответ.

---

## Фаза 7 — тесты, CI, документация

**Сделано.**

- [x] Vitest (`vitest.config.mts`, `vitest.setup.ts`, jsdom)
- [x] `src/shared/lib/icon.test.ts`
- [x] `src/pwa/hashes.test.ts`
- [x] `src/i18n/paths.test.ts`
- [x] `src/pwa/generateAssetHashes.test.ts` (вместо `scripts/generate-asset-hashes.test.ts`)
- [x] `.github/workflows/ci.yml`
- [x] `README.md`: стек, новый проект, локали, PWA, иконка, коммиты

---

## Порядок внедрения

- [x] Фаза 0 + 1 (тулчейн)
- [x] Фаза 2 + 3 (i18n, страница, CSS)
- [x] Фаза 4 (иконка)
- [x] Фаза 5 + 6 (SW + hashes)
- [x] Фаза 7 (тесты, CI, README)

---

## Проверка PWA вручную (обязательная)

На `npm run start` (не `dev`):

- [x] манифест: имя, иконки 192/512, standalone (`GET /manifest.webmanifest`)
- [x] service worker `/sw.js` activated (Chrome headless)
- [x] Cache Storage: `template-pages`, `template-static`, `template-runtime`; IndexedDB с 17 хешами
- [ ] Offline: reload показывает закэшированный HTML
- [ ] Online: Network — HTML уходит в сеть в фоне, UI уже на экране из кэша
- [ ] Поменять контент, `npm run build && npm run start`, открыть: старая страница; закрыть вкладку, открыть снова — новая
- [x] `/asset-hashes.json` — 200 и `no-store`
- [x] `/icon/192` — PNG 192×192; `/icon/13` — 400
- [ ] Lighthouse PWA (installable) — не блокер
- [ ] мобильный viewport / иконка на home screen

Дополнительно проверено на тот момент: `/` и `/en`, 404, `/icon`, `/apple-icon`, `/icon/512`, `Accept-Language: en` не уводил с `/`. С фазы 8 корень `/` редиректит по языку, адрес без префикса не канонический.

---

## Что не копируем из Pxbit

- `@reduxjs/toolkit`, RTK Query, `StoreProvider`
- `src/entities`, `src/features`, `src/widgets` кроме идеи Container
- auth, `SESSION_COOKIE`, редирект на `/login`
- `src/mocks`, `NEXT_PUBLIC_API_URL`
- `docs/openapi.yaml`
- деньги / bigint / валюты

Если новому проекту понадобится FSD — брать слои из Pxbit точечно, не из этого шаблона.

---

## Фаза 8 — префикс локали и локальный стейт

**Сделано.**

- [x] `localePrefix: 'always'`: в URL всегда `/ru/...` или `/en/...`
- [x] `localeDetection: true`: `/` и путь без префикса редиректят на cookie `NEXT_LOCALE`, иначе на язык браузера, иначе на `/ru`
- [x] `localizePath` всегда добавляет префикс; тесты обновлены
- [x] service worker не отдаёт кэш навигации без префикса, чтобы `/` дошёл до proxy
- [x] `src/shared/lib/local-state`: чтение сначала из IndexedDB `template-state`, затем с сервера; `save` пишет локально сразу
- [x] README

---

## Риски

- Кэш HTML с персональными данными. В шаблоне страницы публичные. Если в форке появится сессия — HTML с cookie не класть в SW (фильтр по path).
- iOS PWA: SW есть у установленных приложений, поведение кэша беднее Chrome. SWR всё равно полезен.
- Дублирование diff в `public/sw.js` и `src/pwa/hashes.ts`. Держать тесты на TS-копии, SW проверять вручную по чеклисту фазы 7.
- `sharp` обязателен в production (Next и так это рекомендует). Добавлен в `dependencies`.
- Файл `.next/asset-hashes.json` должен попадать в standalone-копию, если позже включим `output: 'standalone'`. Пока standalone нет — `next start` читает его из `.next/` в cwd.

---

## Фаза 9 — ошибки и проверка живости

**Сделано.**

- [x] `src/shared/lib/report-error.ts` — одна строка JSON: сообщение, `digest`, путь без query. Стек только на сервере. Заголовки запроса не логируются
- [x] `src/instrumentation.ts` — `onRequestError` вызывает `reportError` для рендера, route handler, server action и proxy
- [x] `src/app/[locale]/error.tsx` — тот же `reportError`, на экране только `digest`, кнопка `retry()`
- [x] `src/app/global-error.tsx` — свои `html`/`body` и `globals.css`, без next-intl, текст на ru и en
- [x] `GET /health` — `{ "status": "ok" }`, `Cache-Control: no-store`, `connection()` из-за Cache Components
- [x] proxy не добавляет локаль к `/health`; service worker не кладёт `/health` в кэш
- [x] README
