import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { type AnchorHTMLAttributes, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { LocaleSwitcher } from './LocaleSwitcher';
import messages from '../../../../messages/ru.json';

vi.mock('next/navigation', () => ({
  usePathname: () => '/ru',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  permanentRedirect: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: {
    href: string;
    children: ReactNode;
    prefetch?: boolean;
  } & AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

function renderSwitcher() {
  return render(
    <NextIntlClientProvider locale="ru" messages={messages}>
      <LocaleSwitcher />
    </NextIntlClientProvider>,
  );
}

describe('LocaleSwitcher', () => {
  it('показывает одну кнопку языка и список с флагами', () => {
    renderSwitcher();

    expect(screen.getByRole('checkbox', { name: 'Язык: Русский' })).toBeInTheDocument();
    const menu = screen.getByRole('list', { name: 'Язык' });
    expect(menu).toHaveTextContent('🇷🇺');
    expect(menu).toHaveTextContent('🇬🇧');
    expect(screen.getByRole('link', { name: 'Русский' })).toHaveAttribute('href', '/ru');
    expect(screen.getByRole('link', { name: 'English' })).toHaveAttribute('href', '/en');
  });

  it('на таче открывает список кликом по кнопке', () => {
    renderSwitcher();

    const toggle = screen.getByRole('checkbox', { name: 'Язык: Русский' });
    fireEvent.click(toggle);

    expect(toggle).toBeChecked();
  });
});
