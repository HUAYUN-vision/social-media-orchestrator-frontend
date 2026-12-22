/** Общий HTML без данных аккаунта. Месяц без запроса, затем ещё месяц можно показать копию и обновить её в фоне. */
export const shellDocumentCache = 'private, max-age=2592000, stale-while-revalidate=2592000';

/** Картинка с постоянным адресом. Неделя без запроса, затем месяц можно отдать копию. */
export const publicImageCache = 'public, max-age=604800, stale-while-revalidate=2592000';

/** Байты не меняются, пока в адресе тот же v. Кэш только в браузере этого пользователя. */
export const versionedPrivateImageCache = 'private, max-age=31536000, immutable';
