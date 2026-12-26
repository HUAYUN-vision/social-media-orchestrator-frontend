'use client';

import { Check, CircleAlert } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import styles from './Toast.module.css';

const VISIBLE_MS = 4500;
const EXIT_MS = 180;

export function Toast({ tone, children, onClose }: { tone: 'good' | 'bad'; children: ReactNode; onClose: () => void }) {
  const node = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    const element = node.current;
    if (!element) return;
    try {
      if (!element.matches(':popover-open')) element.showPopover();
      if (!element.matches(':popover-open')) element.removeAttribute('popover');
    } catch {
      element.removeAttribute('popover');
    }
    const hide = window.setTimeout(() => setClosing(true), VISIBLE_MS);
    return () => window.clearTimeout(hide);
  }, []);
  useEffect(() => {
    if (!closing) return;
    const done = window.setTimeout(onClose, EXIT_MS);
    return () => window.clearTimeout(done);
  }, [closing, onClose]);

  const Icon = tone === 'bad' ? CircleAlert : Check;
  return (
    <div
      ref={node}
      popover="manual"
      role={tone === 'bad' ? 'alert' : 'status'}
      data-tone={tone}
      data-closing={closing ? 'true' : undefined}
      className={styles.toast}
      onClick={() => setClosing(true)}
    >
      <Icon size={16} aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

export function useToast() {
  const id = useRef(0);
  const [current, setCurrent] = useState<{ id: number; tone: 'good' | 'bad'; text: string }>();
  const show = useCallback((tone: 'good' | 'bad', text: string) => {
    id.current += 1;
    setCurrent({ id: id.current, tone, text });
  }, []);
  const clear = useCallback(() => setCurrent(undefined), []);
  const node = current ? (
    <Toast key={current.id} tone={current.tone} onClose={clear}>
      {current.text}
    </Toast>
  ) : null;
  return { show, clear, node };
}
