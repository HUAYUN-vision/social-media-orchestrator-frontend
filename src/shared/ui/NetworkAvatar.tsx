import Image from 'next/image';

import instagram from '@/shared/assets/instagram.png';
import telegram from '@/shared/assets/telegram.png';

const logos = { instagram, telegram };

export function NetworkAvatar({ network, size = 32 }: { network: keyof typeof logos; size?: number }) {
  return <Image unoptimized src={logos[network]} width={size} height={size} alt="" />;
}
