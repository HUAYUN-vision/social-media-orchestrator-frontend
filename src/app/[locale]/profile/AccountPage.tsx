'use client';

import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { sections, type Section } from '@/auth/sections';
import { useSession } from '@/auth/SessionProvider';
import { PageLink } from '@/i18n/PageLink';
import { NetworkAvatar } from '@/shared/ui/NetworkAvatar';
import { RequestProgress } from '@/shared/ui/RequestProgress';

import styles from './account.module.css';
import { Automations } from './Automations';
import { ContentLists } from './ContentLists';
import { ProfileForm } from './ProfileForm';
import { Security } from './Security';
import { Social } from './Social';
import { SocialConnection } from './SocialConnection';

export function AccountPage({ section, network }: { section: Section; network?: 'telegram' | 'instagram' }) {
  const { user, restoring, offline } = useSession();
  const t = useTranslations('Account');
  if (restoring || !user) {
    return (
      <main className={styles.main} aria-busy="true">
        <RequestProgress />
      </main>
    );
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
          ) : network === 'instagram' ? null : (
            <>
              <PageLink href="/profile/automations/telegram" className={styles.networkLink}>
                <NetworkAvatar network="telegram" />
                Telegram
                <ChevronRight size={18} aria-hidden="true" />
              </PageLink>
              <PageLink href="/profile/automations/instagram" className={styles.networkLink}>
                <NetworkAvatar network="instagram" />
                Instagram
                <ChevronRight size={18} aria-hidden="true" />
              </PageLink>
              <ContentLists owner={user.id} key={user.id} />
            </>
          )
        ) : section === 'social' ? (
          <>
            <Social key={user.id} id={user.id} />
            <SocialConnection network="instagram" key={'instagram-' + user.id} id={user.id} />
            <SocialConnection network="youtube" key={'youtube-' + user.id} id={user.id} />
          </>
        ) : (
          <Security key={user.id} id={user.id} sessions={section === 'sessions'} />
        )}
      </div>
    </main>
  );
}
