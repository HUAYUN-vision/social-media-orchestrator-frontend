import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import GlobalError from './global-error';

describe('GlobalError', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('показывает оба языка, digest и кнопку повтора', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const retry = vi.fn();
    const error = new Error('layout crashed');
    Object.assign(error, { digest: 'root-9' });

    render(<GlobalError error={error} retry={retry} />);

    expect(screen.getByRole('heading', { name: 'Что-то пошло не так' })).toBeInTheDocument();
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByText('Код / Reference: root-9')).toBeInTheDocument();
    expect(screen.queryByText('layout crashed')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Попробовать снова / Try again' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(
      vi
        .mocked(console.error)
        .mock.calls.map((call) => String(call[0]))
        .join('\n'),
    ).toContain('"digest":"root-9"');
  });
});
