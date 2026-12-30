'use client';

import { ChevronRight, Send } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { sections, type Section } from '@/auth/sections';
import { useSession } from '@/auth/SessionProvider';
import { PageLink } from '@/i18n/PageLink';

import styles from './account.module.css';
import { Automations } from './Automations';
import { ProfileForm } from './ProfileForm';
import { Security } from './Security';
import { Social } from './Social';

export function AccountPage({ section, network }: { section: Section; network?: 'telegram' }) {
  const { user, restoring, offline } = useSession();
  const t = useTranslations('Account');
  if (restoring || !user) {
    return <main className={styles.main} aria-busy="true" />;
  }

  return (
    <main className={styles.main}>
      <div className={styles.content}>
        <h1>{t('title')}</h1>
        <nav className={styles.tabs} aria-label={t('title')}>
          {sections.map(({ href, title, icon: Icon }) => (
            <PageLink href={href} key={href} aria-current={section === title ? 'page' : undefined}>
              <Icon size={18} />
              {t(title)}
            </PageLink>
          ))}
        </nav>
        {offline && <p role="status">{t('offline')}</p>}
        {section === 'profile' ? (
          <ProfileForm key={user.id} user={user} />
        ) : section === 'automations' ? (
          network === 'telegram' ? (
            <Automations key={user.id} owner={user.id} />
          ) : (
            <PageLink href="/profile/automations/telegram" className={styles.networkLink}>
              <Send size={20} aria-hidden="true" />
              Telegram
              <ChevronRight size={18} aria-hidden="true" />
            </PageLink>
          )
        ) : section === 'social' ? (
          <Social key={user.id} id={user.id} />
        ) : (
          <Security key={user.id} id={user.id} sessions={section === 'sessions'} />
        )}
      </div>
    </main>
  );
}
