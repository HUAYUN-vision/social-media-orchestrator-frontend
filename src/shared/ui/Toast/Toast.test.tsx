import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Toast } from './Toast';

afterEach(() => {
  vi.useRealTimers();
});

describe('Toast', () => {
  it('само закрывает уведомление', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(
      <Toast tone="good" onClose={onClose}>
        Изменения сохранены
      </Toast>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Изменения сохранены');
    act(() => {
      vi.advanceTimersByTime(4500);
    });
    expect(screen.getByRole('status')).toHaveAttribute('data-closing', 'true');
    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('показывает ошибку как предупреждение', () => {
    render(
      <Toast tone="bad" onClose={() => undefined}>
        Не удалось выполнить действие
      </Toast>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Не удалось выполнить действие');
  });
});
