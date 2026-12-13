import { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import { Container } from '@/shared/ui/Container';

export default async function NotFoundPage() {
  const t = await getTranslations('NotFound');

  return (
    <main>
      <Container>
        <h1>{t('title')}</h1>
        <Link href="/">{t('backHome')}</Link>
      </Container>
    </main>
  );
}
