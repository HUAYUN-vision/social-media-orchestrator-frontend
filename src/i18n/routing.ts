import { defineRouting } from 'next-intl/routing';

export const routing = defineRouting({
  // Чтобы добавить язык: положите messages/<locale>.json и допишите локаль сюда.
  locales: ['ru', 'en'],
  defaultLocale: 'ru',
  // В адресе всегда есть префикс: /ru/... или /en/.... Корень `/` — не страница, а редирект.
  localePrefix: 'always',
  // Редирект с адреса без префикса: cookie NEXT_LOCALE, затем Accept-Language, иначе ru.
  localeDetection: true,
});

export type Locale = (typeof routing.locales)[number];
