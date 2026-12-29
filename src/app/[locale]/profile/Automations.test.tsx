import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { Automations } from './Automations';

vi.mock('next-intl', () => ({ useLocale: () => 'ru' }));
vi.mock('@/i18n/PageLink', () => ({ PageLink: () => null }));
afterEach(() => vi.unstubAllGlobals());

it('focuses missing fields, rejects an unreachable recipient and allows saving after a successful recheck', async () => {
  let ready = false;
  const save = vi.fn();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const command = init?.body && JSON.parse(String(init.body));
    if (command?.op === 'recipientStatus') return Response.json({ status: ready ? 'ready' : 'unavailable' });
    if (command?.op === 'save') {
      save(command);
      return Response.json({ ok: true });
    }
    return Response.json(
      url.includes('?') ? { dialogs: [] } : { rules: [], history: [], accounts: [{ telegramId: '1', name: 'Alice' }] },
    );
  });
  render(<Automations owner="me" />);
  fireEvent.click(await screen.findByText('Создать сценарий'));
  const submit = screen.getByText('Сохранить');
  fireEvent.click(submit);
  const name = screen.getByRole('textbox', { name: /Название сценария/ });
  await waitFor(() => expect(name).toHaveFocus());
  fireEvent.change(name, { target: { value: 'Test' } });
  fireEvent.change(screen.getByLabelText('Тип действия'), { target: { value: 'notify' } });
  await screen.findByText(/Получателю нужно открыть бота/);
  fireEvent.change(screen.getByRole('textbox', { name: /Текст сообщения/ }), { target: { value: 'Hello' } });
  fireEvent.click(submit);
  await waitFor(() => expect(document.activeElement).toHaveTextContent('Кого оповестить'));
  expect(save).not.toHaveBeenCalled();
  ready = true;
  fireEvent.click(screen.getByText('Проверить ещё раз'));
  await screen.findByText('Бот может отправлять уведомления получателю.');
  fireEvent.click(submit);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
});
