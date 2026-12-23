import type { ReactNode } from 'react';

import { RequireSession } from '@/auth/RequireSession';

/** Всё дерево /profile только для вошедшего. Новый раздел аккаунта наследует проверку. */
export default function ProfileLayout({ children }: { children: ReactNode }) {
  return <RequireSession>{children}</RequireSession>;
}
