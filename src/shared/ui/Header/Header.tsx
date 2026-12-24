'use client';

import { LogOut } from 'lucide-react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';

import { useAccount } from '@/auth/account-cache';
import type { User } from '@/auth/model';
import { sections } from '@/auth/sections';
import { useSession } from '@/auth/SessionProvider';
import { PageLink } from '@/i18n/PageLink';
import logo from '@/shared/assets/app-icon-solid.png';
import { Avatar } from '@/shared/ui/Avatar/Avatar';
import { Container } from '@/shared/ui/Container';
import { LocaleSwitcher } from '@/shared/ui/LocaleSwitcher';
import { ThemeToggle } from '@/shared/ui/ThemeToggle';

import styles from './Header.module.css';

const LOGO_HEIGHT = 40;
const LOGO_WIDTH = Math.round((LOGO_HEIGHT * logo.width) / logo.height);

export function Header() {
  const { user, restoring, offline, syncing } = useSession();
  const cache = useAccount();
  const t = useTranslations('Metadata');
  const account = useTranslations('Header');
  const updating = !offline && (syncing || cache.syncing);

  return (
    <header className={styles.header}>
      {updating && <div className={styles.sync} role="progressbar" aria-label={account('syncing')} />}
      <Container className={styles.inner}>
        <PageLink href="/" className={styles.logo}>
          <Image src={logo} alt={t('title')} width={LOGO_WIDTH} height={LOGO_HEIGHT} priority unoptimized />
        </PageLink>
        <div className={styles.actions}>
          <LocaleSwitcher />
          {user ? (
            <AccountMenu key={user.id} user={user} />
          ) : (
            <>
              <ThemeToggle compact />
              <PageLink href="/login" className={styles.account}>
                {offline && (
                  <span className={styles.offline} aria-label={account('offline')} title={account('offline')} />
                )}
                {restoring ? (
                  <span id="initial-account" data-sign-in={account('signIn')} suppressHydrationWarning>
                    …
                  </span>
                ) : (
                  account('signIn')
                )}
              </PageLink>
            </>
          )}
        </div>
      </Container>
    </header>
  );
}

function AccountMenu({ user }: { user: User }) {
  const t = useTranslations('Account');
  const header = useTranslations('Header');
  const { logout, offline } = useSession();
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function outside(event: Event) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div ref={root} className={styles.root}>
      <button
        ref={trigger}
        type="button"
        className={styles.trigger}
        aria-label={t('menu', { name: user.name })}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <Avatar name={user.name} photo={user.photoData} />
        {offline && <span className={styles.offline} title={header('offline')} />}
      </button>
      {open && (
        <nav id={id} className={styles.menu} aria-label={t('title')}>
          <strong>{user.name}</strong>
          {sections.map(({ href, title, icon: Icon }) => (
            <PageLink href={href} key={href} onClick={() => setOpen(false)}>
              <Icon size={18} />
              {t(title)}
            </PageLink>
          ))}
          <ThemeToggle />
          <button type="button" className={styles.logout} onClick={logout}>
            <LogOut size={18} />
            {t('logout')}
          </button>
        </nav>
      )}
    </div>
  );
}
