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

## Вход через Google и Telegram

Обработчики Next.js работают на `/auth/`. Префикс `/api/` остаётся у отдельного бэкенда. Для встроенной SQLite требуется Node.js 22.13+ из ветки 22 или актуальная LTS.

1. Задайте серверную переменную `SITE_URL` с публичным HTTPS-адресом сайта без пути. Локально по умолчанию используется текущий адрес на localhost или 127.0.0.1. Прокси должен передавать исходный Host.
2. Создайте OAuth-клиент типа Web application в [Google Cloud](https://developers.google.com/identity/openid-connect/openid-connect), настройте экран согласия и зарегистрируйте точный redirect URI `https://example.com/auth/callback/google`. Задайте `GOOGLE_CLIENT_ID` и `GOOGLE_CLIENT_SECRET`.
3. В [BotFather → Login Widget](https://core.telegram.org/bots/telegram-login#registering-your-allowed-urls) добавьте origin сайта и `https://example.com/auth/callback/telegram` в Allowed URLs. Скопируйте Client ID и Client Secret в `TELEGRAM_CLIENT_ID` и `TELEGRAM_CLIENT_SECRET`. Для обычного OAuth токен бота не используется.
4. Если сайт открывают как Telegram Mini App, кнопка «Продолжить с Telegram» не уходит на другую вкладку. Браузер отправляет уже подписанный `initData` на `POST /auth/telegram/webapp`, сервер проверяет подпись и открывает ту же сессию, что и OAuth. С `TELEGRAM_CLIENT_ID` хватает поля `signature` (Bot API 8.0+). Если миниапп открывает другой бот, задайте его токен в `TELEGRAM_BOT_TOKEN`, чтобы сервер проверил `hash`.
5. Замените example.com на свой домен. Поместите значения в `.env.local` или серверное окружение, перезапустите приложение и откройте `/ru/login`. Можно включить один способ входа. Без пары ключей соответствующая кнопка недоступна.

### Ошибка Google `redirect_uri_mismatch`

В [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients) откройте веб-клиент, чей Client ID совпадает с `GOOGLE_CLIENT_ID`. В разделе **Authorized redirect URIs** добавьте отдельной строкой адрес возврата для каждого окружения и сохраните изменения.

| Откуда открываете сайт  | Authorized redirect URI                      |
| ----------------------- | -------------------------------------------- |
| `http://localhost:3000` | `http://localhost:3000/auth/callback/google` |
| `http://127.0.0.1:3000` | `http://127.0.0.1:3000/auth/callback/google` |
| `https://example.com`   | `https://example.com/auth/callback/google`   |

Укажите свой домен и порт. Схема, имя хоста, порт и путь должны [совпадать полностью](https://developers.google.com/identity/openid-connect/openid-connect). У адреса возврата нет префикса языка и завершающего слеша. Запись в **Authorized JavaScript origins** не заменяет redirect URI. После сохранения заново начните вход с `/ru/login`.

### Telegram на localhost через ngrok

Для локальной разработки с Google и Telegram одновременно открывайте сайт на `http://localhost:3000/ru/login`. На адреса возврата с localhost Telegram может отвечать `redirect_uri required`, даже если параметр присутствует.

1. Установите ngrok CLI, настройте его токен и выберите постоянный HTTPS-домен.
2. В BotFather → Login Widget → Allowed URLs зарегистрируйте домен и `https://your-domain.ngrok-free.dev/auth/callback/telegram`, подставив свой домен.
3. В `.env.local` добавьте `TELEGRAM_DEV_ORIGIN=https://your-domain.ngrok-free.dev`. Оставьте `SITE_URL` пустым для локальной разработки.
4. Запустите `npm run dev` и в отдельном терминале `npm run dev:telegram`. Если ngrok покажет предупреждение для вашего домена, нажмите **Visit Site**. Чтобы закрыть туннель, остановите вторую команду через Ctrl+C.

Туннель обслуживает только возврат из Telegram. После авторизации браузер возвращается на localhost с одноразовым кодом и state. Next.js проверяет их с исходной cookie и использует публичный адрес туннеля при обмене кода. Google продолжает использовать localhost. В production настройка `TELEGRAM_DEV_ORIGIN` игнорируется.

### Аккаунты и сессии

При первом входе сервер создаёт профиль по паре из провайдера и идентификатора `sub`. Пользователь открывает настройки через аватар в шапке. В разделе `/ru/profile` можно изменить имя и загрузить или удалить фото. Заданное имя сохраняется при повторных входах. Сервер обрезает фото до квадрата и сохраняет WebP 256 × 256 в SQLite.

В разделе `/ru/profile/security` можно привязать второй способ входа. Привязка использует те же адреса возврата Google и Telegram и действует только в сессии, в которой начата. Если второй способ уже принадлежит другому профилю, сервер отклоняет привязку. Токены провайдера не сохраняются.

В разделе `/ru/profile/sessions` видны активные сессии, время входа и последней проверки. Браузер и устройство определяются по User-Agent. У старых сессий эти данные могут отсутствовать. Сервер хранит хеш случайного токена сессии, а браузер получает токен в HttpOnly-cookie на 30 дней. В списке используется отдельный идентификатор. Отзыв на сервере действует сразу, открытая вкладка проверяет сессию при возврате в фокус и раз в минуту, пока видима.

### Двухэтапная проверка

В «Безопасности» пользователь сканирует QR-код или вводит ключ в Google Authenticator и подтверждает настройку кодом в течение 10 минут. Сервер генерирует QR-код локально. Сохраните восемь одноразовых резервных кодов при включении проверки. Они подходят для входа и отключения проверки, если вы потеряли телефон.

После включения проверки новый вход требует второго шага в течение 5 минут после ответа провайдера. Для привязки и завершения любой сессии из списка нужен свежий код приложения. Выход из меню завершает текущую сессию без кода и работает офлайн. После пяти неверных попыток проверка блокируется на 5 минут.

Для production задайте **AUTH_TOTP_KEY** до первой настройки двухэтапной проверки. Сгенерируйте 32 случайных байта командой `openssl rand -base64 32`. Храните значение в хранилище секретов отдельно от SQLite. Без переменной при первой настройке сервер создаст двоичный файл `<AUTH_DB_PATH>.key` с правами 0600. Не заменяйте ключ при обновлении. Если переходите с файла на переменную, используйте содержимое того же файла в Base64. Без исходного ключа сервер не сможет проверить коды приложения.

По умолчанию файл базы — `data/auth.sqlite` относительно рабочего каталога. Путь можно изменить через `AUTH_DB_PATH`. Для Docker подключите **постоянный том к /app/data** с правом записи для пользователя node, чтобы обновления контейнера сохраняли аккаунты и сессии. Такая конфигурация рассчитана на один сервер с локальным диском.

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
docker run --rm -p 3000:3000 --env-file .env.local -v smo-data:/app/data social-media-orchestrator-frontend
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

При наличии cookie профиля браузер начинает читать сессию из IndexedDB (`template-state`) в начале HTML, до загрузки React. Шапка показывает сохранённое имя, а SessionProvider использует ту же запись как начальное состояние и затем запрашивает `GET /auth/session`. Первый показ страницы ждёт локальную запись до 200 мс. Если чтение затянулось или профиль ещё не сохранён, до получения данных в кнопке отображается «…».

При восстановлении связи или возврате в окно данные проверяются повторно. Если IndexedDB недоступна, работает загрузка по сети.

Копия профиля показывается только при совпадении с публичной cookie `smo_profile`. Доступ к закрытым данным всегда проверяйте на сервере. При выходе профиль скрывается сразу, в том числе без сети. Если сервер недоступен, отзыв сессии повторяется при восстановлении связи в открытом приложении или при следующем запуске. Для нового входа нужна сеть.

Для других данных используйте ключ с ID пользователя, например `user:${userId}:posts`. Пока сеть не ответила, на экране локальная копия. Успешный ответ сервера перезаписывает IndexedDB. Ошибка сети локальную копию не стирает. Запись тоже сначала попадает в IndexedDB.

```tsx
const { value, pending, error, save } = useLocalFirst(`user:${userId}:profile`, fetchProfile, {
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

- После первой загрузки с сетью и завершения подготовки кэша доступны главная и вход на обоих языках. Для переходов без сети PageLink сразу открывает сохранённый HTML. Если редирект с `/` или `/login` недоступен, используется последняя сохранённая локаль.
- HTML-оболочки в production браузер хранит месяц (`private, max-age=2592000`), затем ещё месяц может показать копию и обновить её в фоне. Повторный переход по ссылке в течение месяца берётся из кэша роутера и не ходит на сервер. Service worker по-прежнему отдаёт эти HTML из Cache Storage. Запросы к `/auth/`, `/api/` и RSC в кеш service worker не попадают.
- CSS и JS из `/_next/static/` браузер хранит год: в имени файла есть хеш (`immutable`). Картинки `/icon`, `/apple-icon`, `/logo.jpg`, apple-touch и splash — неделю. Фото профиля `/auth/photo?v=` хранится год, новый файл получает новый адрес.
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

### Личные аккаунты Telegram

В разделе «Профиль → Социальные сети» можно подключить несколько аккаунтов по QR-коду или по номеру телефона в международном формате и коду подтверждения. Способ доставки кода выбирает Telegram. Для сканирования QR-кода нужен Telegram на втором устройстве. При включённой двухэтапной проверке сайт запросит облачный пароль. Он передаётся серверу для входа и в базе не сохраняется.

Укажите в окружении сервера `TELEGRAM_API_ID` и `TELEGRAM_API_HASH` из [Telegram Apps](https://my.telegram.org/apps). Один раз создайте `TELEGRAM_SESSION_KEY` командой `openssl rand -base64 32`. Храните ключ отдельно от базы и сохраняйте между перезапусками. При его потере потребуется подключить аккаунты заново.

Запускайте один постоянно работающий процесс Node.js с постоянным томом для SQLite и исходящим доступом к Telegram. Используйте HTTPS. Сессии MTProto зашифрованы AES-256-GCM. Они продолжают работать после выхода с сайта. Сервер восстанавливает подключения при запуске и раз в минуту проверяет соединения. События `telegramEvents` с именем `update` содержат `owner`, `telegramId` и `update`. Переписка не сохраняется, доставка событий за время простоя не гарантируется.

При отключении сервер удаляет локальную сессию только после подтверждения выхода или недействительности сессии со стороны Telegram. Если связь прервалась, повторите отключение или завершите сессию в Telegram в разделе «Настройки → Устройства».

### Медиафайлы списков

Оригиналы хранятся в отдельной закрытой папке Google Drive. Включите Google Drive API
в проекте существующего OAuth-клиента Google. Ansible передаёт приложению его
Client ID и Client Secret из настроек входа через Google. Для аккаунта хранения
получите отдельный refresh token с offline-доступом и областью `drive.file`.
Создайте папку через Drive API от имени приложения. В Ansible Vault задайте
`vault_social_media_orchestrator_media_drive_refresh_token` и
`vault_social_media_orchestrator_media_drive_folder_id`. Для локального запуска
соответствующие имена переменных окружения перечислены в `.env.example`.

При инициализации хранилища приложение запускает перенос прежних вложений из SQLite.
Локальные данные удаляются только после подтверждения загрузки. Квота составляет
1 000 000 000 байт на пользователя по всем спискам вместе. Незавершённые загрузки
резервируют место до отмены или истечения 24 часов с последней переданной части.
