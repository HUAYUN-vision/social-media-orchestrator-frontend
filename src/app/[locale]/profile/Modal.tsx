import { useEffect, useRef, type ReactNode } from 'react';

import styles from './account.module.css';

export function Modal({ children, close, locked }: { children: ReactNode; close: () => void; locked: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="modal-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!locked) close();
      }}
    >
      {children}
    </dialog>
  );
}
