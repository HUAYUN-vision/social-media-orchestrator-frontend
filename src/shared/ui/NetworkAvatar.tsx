import Image from 'next/image';

import instagram from '@/shared/assets/instagram.png';
import telegram from '@/shared/assets/telegram.png';

const logos = { instagram, telegram };

export function NetworkAvatar({ network, size = 32 }: { network: keyof typeof logos | 'youtube'; size?: number }) {
  if (network === 'youtube') {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
        <rect x="1" y="5" width="30" height="22" rx="6" fill="#ff0033" />
        <path d="M13 11l9 5-9 5z" fill="white" />
      </svg>
    );
  }
  return <Image unoptimized src={logos[network]} width={size} height={size} alt="" />;
}
