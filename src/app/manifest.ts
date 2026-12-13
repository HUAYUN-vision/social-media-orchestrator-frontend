import type { MetadataRoute } from 'next';

import { publicEnv } from '@/shared/config/env';

export default function manifest(): MetadataRoute.Manifest {
  const name = publicEnv.NEXT_PUBLIC_APP_NAME;

  return {
    name,
    short_name: name,
    description: name,
    start_url: '/',
    display: 'standalone',
    background_color: '#0a0a0a',
    theme_color: '#0a0a0a',
    icons: [
      { src: '/icon/192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon/512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
