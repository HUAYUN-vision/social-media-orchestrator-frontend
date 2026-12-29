import Image from 'next/image';
import { useState } from 'react';

import styles from './Avatar.module.css';

export function Avatar({
  name,
  photo,
  size = 40,
  loading = 'eager',
}: {
  name: string;
  photo?: string;
  size?: number;
  loading?: 'eager' | 'lazy';
}) {
  const [failed, setFailed] = useState<string>();
  const words = name.trim().split(/\s+/);
  const initials = [words[0], words.length > 1 ? words.at(-1) : '']
    .map((word) => Array.from(word || '')[0])
    .join('')
    .toUpperCase();
  return (
    <span aria-hidden="true" className={styles.avatar} style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {photo && failed !== photo ? (
        <Image
          src={photo}
          alt=""
          width={size}
          height={size}
          unoptimized
          loading={loading}
          decoding="sync"
          onError={() => setFailed(photo)}
        />
      ) : (
        initials || '?'
      )}
    </span>
  );
}
