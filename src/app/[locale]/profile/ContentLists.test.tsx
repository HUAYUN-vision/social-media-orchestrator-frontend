import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { ContentLists } from './ContentLists';

vi.mock('next-intl', () => ({ useLocale: () => 'ru' }));
afterEach(() => vi.unstubAllGlobals());

it('shows saved private media and previews a selected video before checking the remaining space', async () => {
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL() {
        return 'blob:preview';
      }
      static override revokeObjectURL() {}
    },
  );
  vi.stubGlobal('fetch', async () =>
    Response.json({
      used: 999999999,
      limit: 1000000000,
      names: ['videos'],
      entries: [{ id: 7, name: 'videos', text: '', filename: 'photo.jpg', mime: 'image/jpeg' }],
    }),
  );
  render(<ContentLists owner="user" />);
  fireEvent.change(await screen.findByLabelText('Выберите список'), { target: { value: 'videos' } });
  expect(screen.getByAltText('photo.jpg')).toHaveAttribute('src', '/auth/content-lists?media=7');
  fireEvent.change(screen.getByLabelText('Медиафайл'), {
    target: { files: [new File(['abc'], 'video.mp4', { type: 'video/mp4' })] },
  });
  expect(screen.getByLabelText('video.mp4')).toHaveAttribute('src', 'blob:preview');
  expect(screen.getByRole('alert')).toHaveTextContent('Не хватает');
  expect(screen.getByRole('button', { name: 'Добавить в конец списка' })).toBeDisabled();
});

it('shows confirmed upload progress and keeps the saving indicator until the server responds', async () => {
  const contents = { used: 0, limit: 1000000000, names: ['videos'], entries: [] };
  const lastPart = Promise.withResolvers<Response>();
  const save = Promise.withResolvers<Response>();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL() {
        return 'blob:upload';
      }
      static override revokeObjectURL() {}
    },
  );
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') return url.endsWith('offset=0') ? new Response() : lastPart.promise;
    if (init?.method === 'POST')
      return JSON.parse(String(init.body)).op === 'upload' ? Response.json({ token: 'test' }) : save.promise;
    return Response.json(contents);
  });
  render(<ContentLists owner="user" />);
  fireEvent.change(await screen.findByLabelText('Выберите список'), { target: { value: 'videos' } });
  fireEvent.change(screen.getByLabelText('Медиафайл'), {
    target: { files: [new File([new Uint8Array(1024 * 1024)], 'video.mp4', { type: 'video/mp4' })] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Добавить в конец списка' }));
  await waitFor(() =>
    expect(screen.getByRole('progressbar', { name: 'Загрузка файла' })).toHaveAttribute('aria-valuenow', '50'),
  );
  lastPart.resolve(new Response());
  expect(await screen.findByRole('progressbar', { name: 'Сохранение…' })).not.toHaveAttribute('aria-valuenow');
  save.resolve(Response.json(contents));
  await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
});
