'use client';

import { useTranslations } from 'next-intl';

import { sections, type Section } from '@/auth/sections';
import { useSession } from '@/auth/SessionProvider';
import { PageLink } from '@/i18n/PageLink';

import styles from './account.module.css';
import { ProfileForm } from './ProfileForm';
import { Security } from './Security';

export function AccountPage({ section }: { section: Section }) {
  const { user, restoring, offline } = useSession();
  const t = useTranslations('Account');
  const header = useTranslations('Header');
  return (
    <main className={styles.main}>
      <div className={styles.content}>
        <h1>{t('title')}</h1>
        {restoring ? (
          <div aria-busy="true" />
        ) : !user ? (
          <div className={styles.card}>
            <p>{t('guest')}</p>
            <PageLink className={styles.primary} href="/login">
              {header('signIn')}
            </PageLink>
          </div>
        ) : (
          <>
            <nav className={styles.tabs} aria-label={t('title')}>
              {sections.map(({ href, title, icon: Icon }) => (
                <PageLink href={href} key={href} aria-current={section === title ? 'page' : undefined}>
                  <Icon size={18} />
                  {t(title)}
                </PageLink>
              ))}
            </nav>
            {offline ? (
              <p role="status">{t('offline')}</p>
            ) : section === 'profile' ? (
              <ProfileForm key={user.id} user={user} />
            ) : (
              <Security key={user.id} id={user.id} sessions={section === 'sessions'} />
            )}
          </>
        )}
      </div>
    </main>
  );
}
