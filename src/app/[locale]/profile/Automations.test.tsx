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

it('checks history for a draft and hides the old matches after editing its exclusions', async () => {
  const commands: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.body) {
      const command = JSON.parse(String(init.body));
      commands.push(command.op);
      expect(command.rule.keywords).toBe('цена');
      expect(command.source).toBe('7');
      return Response.json({
        scanned: 2,
        matched: 1,
        overlapping: 0,
        truncated: false,
        examples: [{ id: 2, date: 100, text: 'Какая цена?', conflicts: [] }],
      });
    }
    return Response.json(
      url.includes('?')
        ? { dialogs: [{ id: '7', kind: 'private', name: 'Bob' }] }
        : { accounts: [{ telegramId: '1', name: 'Alice' }], rules: [], history: [] },
    );
  });
  render(<Automations owner="me" />);
  fireEvent.click(await screen.findByText('Создать сценарий'));
  fireEvent.change(screen.getByLabelText('Ключевые фразы через запятую'), { target: { value: 'цена' } });
  fireEvent.click(screen.getByText('Проверить на истории Telegram'));
  fireEvent.click(screen.getByText('Где проверить правило'));
  fireEvent.click(await screen.findByRole('button', { name: /Bob/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Проверить историю' }));
  await screen.findByText('Какая цена?');
  fireEvent.change(screen.getByLabelText('Исключающие фразы через запятую'), { target: { value: 'какая' } });
  expect(screen.queryByText('Какая цена?')).toBeNull();
  expect(commands).toEqual(['history']);
});
