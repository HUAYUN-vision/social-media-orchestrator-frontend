import Image from 'next/image';
import { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import logo from '@/shared/assets/app-icon-solid.png';
import { Container } from '@/shared/ui/Container';
import { LocaleSwitcher } from '@/shared/ui/LocaleSwitcher';

import styles from './Header.module.css';

const LOGO_HEIGHT = 40;
const LOGO_WIDTH = Math.round((LOGO_HEIGHT * logo.width) / logo.height);

export async function Header() {
  const t = await getTranslations('Metadata');

  return (
    <header className={styles.header}>
      <Container className={styles.inner}>
        <Link href="/" className={styles.logo}>
          <Image src={logo} alt={t('title')} width={LOGO_WIDTH} height={LOGO_HEIGHT} priority />
        </Link>
        <LocaleSwitcher />
      </Container>
    </header>
  );
}
