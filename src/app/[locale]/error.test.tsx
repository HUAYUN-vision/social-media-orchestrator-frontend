import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ErrorPage from './error';
import messages from '../../../messages/ru.json';

function renderError(error: unknown, retry: () => void = () => undefined) {
  return render(
    <NextIntlClientProvider locale="ru" messages={messages}>
      <ErrorPage error={error} retry={retry} />
    </NextIntlClientProvider>,
  );
}

describe('ErrorPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('показывает digest и не показывает текст исключения', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('database password leaked');
    Object.assign(error, { digest: 'abc123' });

    renderError(error);

    expect(screen.getByRole('heading', { name: 'Что-то пошло не так' })).toBeInTheDocument();
    expect(screen.getByText('Код: abc123')).toBeInTheDocument();
    expect(screen.queryByText('database password leaked')).not.toBeInTheDocument();
    expect(
      vi
        .mocked(console.error)
        .mock.calls.map((call) => String(call[0]))
        .join('\n'),
    ).toContain('"digest":"abc123"');
  });

  it('без digest не рисует код и повторяет рендер по кнопке', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const retry = vi.fn();

    renderError(new Error('temporary'), retry);

    expect(screen.queryByText(/Код:/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Попробовать снова' }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
