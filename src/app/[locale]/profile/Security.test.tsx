import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { AnchorHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { accountKey, profileCookie, type Account, type Session } from '@/auth/model';
import { SessionProvider } from '@/auth/SessionProvider';
import { indexedDbStore } from '@/shared/lib/local-state';
import { createMemoryStore } from '@/shared/lib/local-state/memory';
import { Header } from '@/shared/ui/Header';

import { AccountPage } from './AccountPage';
import messages from '../../../../messages/ru.json';

vi.mock('next/image', () => ({ default: () => null }));
vi.mock('@/i18n/PageLink', () => ({
  PageLink: ({ children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a>,
}));
vi.mock('@/shared/ui/LocaleSwitcher', () => ({ LocaleSwitcher: () => null }));

const sessionKey = 'auth:session:v1';
const saved: Session = { user: { id: 'alice', name: 'Local', provider: 'google' }, providers: ['google'] };
const account: Account = {
  linked: ['google'],
  protected: true,
  sessions: [
    {
      id: 'device',
      current: true,
      device: 'Safari · Mac',
      provider: 'google',
      created: 1_700_000_000_000,
      seen: 1_700_000_100_000,
    },
  ],
};

function renderAccount(section: 'security' | 'sessions' | 'profile') {
  return render(
    <NextIntlClientProvider locale="ru" messages={messages} timeZone="UTC">
      <SessionProvider>
        <Header />
        <AccountPage section={section} />
      </SessionProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(async () => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute('open');
  };
  const store = createMemoryStore();
  vi.spyOn(indexedDbStore, 'read').mockImplementation(store.read);
  vi.spyOn(indexedDbStore, 'write').mockImplementation(store.write);
  await store.write(sessionKey, saved);
  await store.write(accountKey('alice'), account);
  document.cookie = profileCookie + '=alice; Path=/';
});

afterEach(() => {
  document.cookie = profileCookie + '=; Max-Age=0; Path=/';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Security', () => {
  it('показывает кеш сессий до ответа сервера и заменяет его свежими данными', async () => {
    const remote = Promise.withResolvers<Response>();
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => (url === '/auth/account' ? remote.promise : Promise.resolve(Response.json(saved)))),
    );

    renderAccount('sessions');

    expect(await screen.findByText('Safari · Mac')).toBeInTheDocument();
    expect(screen.queryByText('Загрузка…')).toBeNull();
    expect(screen.getByRole('progressbar', { name: 'Обновление данных' })).toBeInTheDocument();

    remote.resolve(
      Response.json({
        id: 'alice',
        account: { ...account, sessions: [{ ...account.sessions[0], device: 'Firefox' }] },
      }),
    );

    expect(await screen.findByText('Firefox')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
    expect(await indexedDbStore.read(accountKey('alice'))).toMatchObject({
      value: { sessions: [expect.objectContaining({ device: 'Firefox' })] },
    });
  });

  it('оставляет сохранённые настройки доступными без сети', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline'))),
    );

    renderAccount('sessions');

    expect(await screen.findByText('Safari · Mac')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Для изменения настроек подключитесь к интернету.');
    expect(screen.getByRole('button', { name: 'Завершить' })).toBeDisabled();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('не показывает гостю страницу сессий и кнопку входа', async () => {
    document.cookie = profileCookie + '=; Max-Age=0; Path=/';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ user: null, providers: [] })));

    renderAccount('sessions');

    const page = screen.getByRole('main');
    expect(page).toHaveAttribute('aria-busy', 'true');
    expect(page).not.toHaveTextContent('Войти');
    expect(screen.queryByRole('heading', { name: 'Мой аккаунт' })).toBeNull();
  });

  it('показывает сохранённый профиль без сети и не даёт его менять', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline'))),
    );

    renderAccount('profile');

    expect(await screen.findByDisplayValue('Local')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDisabled();
  });

  it('показывает пункты запроса кода и подтверждает изменение', async () => {
    const posted: { command?: { point?: string; enabled?: boolean }; code?: string }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (init?.body) {
          posted.push(JSON.parse(String(init.body)));
          return Promise.resolve(Response.json({ account: { ...account, prompts: ['revoke', 'policy', 'methods'] } }));
        }
        const body =
          url === '/auth/session'
            ? saved
            : { id: 'alice', account: { ...account, prompts: ['login', 'revoke', 'policy', 'methods'] } };
        return Promise.resolve(Response.json(body));
      }),
    );

    renderAccount('security');

    const toggle = await screen.findByRole('button', { name: 'Когда запрашивать код' });
    expect(screen.queryByRole('switch')).toBeNull();
    fireEvent.click(toggle);
    const login = await screen.findByRole('switch', { name: 'Новый вход на устройстве' });
    expect(login).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Удаление сессии с другого устройства' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Изменение этих пунктов' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Добавление или удаление способа входа' })).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.queryByRole('switch')).toBeNull();
    fireEvent.click(toggle);
    fireEvent.click(login);
    expect(await screen.findByRole('dialog')).toHaveTextContent('Новый вход на устройстве');
    fireEvent.change(screen.getByLabelText('Код из приложения'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(posted).toEqual([
      expect.objectContaining({ command: { action: 'prompts', point: 'login', enabled: false }, code: '123456' }),
    ]);
    expect(screen.getByRole('switch', { name: 'Новый вход на устройстве' })).toHaveAttribute('aria-checked', 'false');
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Изменения сохранены');
    expect(status.closest('section')).toBeNull();
  });

  it('меняет пункт без кода, если подтверждение этих настроек выключено', async () => {
    const stored = { ...account, linked: ['google', 'telegram'] as const, prompts: ['login', 'revoke', 'methods'] };
    await indexedDbStore.write(accountKey('alice'), stored);
    const posted: { code?: string; command?: object }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (init?.body) {
          posted.push(JSON.parse(String(init.body)));
          return Promise.resolve(Response.json({ account: { ...stored, prompts: ['revoke', 'methods'] } }));
        }
        return Promise.resolve(Response.json(url === '/auth/session' ? saved : { id: 'alice', account: stored }));
      }),
    );

    renderAccount('security');
    expect(await screen.findAllByRole('button', { name: 'Отвязать' })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Когда запрашивать код' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Новый вход на устройстве' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() =>
      expect(posted).toEqual([
        expect.objectContaining({ command: { action: 'prompts', point: 'login', enabled: false }, code: '' }),
      ]),
    );
  });

  it('скрывает пункты, пока Google Authenticator не подключён', async () => {
    const stored = { ...account, protected: false, prompts: [] };
    await indexedDbStore.write(accountKey('alice'), stored);
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(Response.json(url === '/auth/session' ? saved : { id: 'alice', account: stored })),
      ),
    );

    renderAccount('security');

    expect(await screen.findByRole('button', { name: 'Подключить' })).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Отвязать' })).toBeNull();
  });

  it('просит код для этой сессии и для чужой только когда пункт включён', async () => {
    const stored = {
      ...account,
      prompts: ['login', 'policy', 'methods'],
      sessions: [account.sessions[0]!, { ...account.sessions[0]!, id: 'other', current: false, device: 'iPhone' }],
    };
    await indexedDbStore.write(accountKey('alice'), stored);
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(Response.json(url === '/auth/session' ? saved : { id: 'alice', account: stored })),
      ),
    );

    renderAccount('sessions');
    const [current, other] = await screen.findAllByRole('button', { name: 'Завершить' });
    fireEvent.click(current!);
    expect(screen.getByLabelText('Код из приложения')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    fireEvent.click(other!);
    expect(screen.queryByLabelText('Код из приложения')).toBeNull();
    expect(screen.getByRole('dialog')).toHaveTextContent('iPhone');
  });
});
