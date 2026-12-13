import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

import { securityHeaders } from './src/shared/config/security-headers';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  reactStrictMode: true,
  reactCompiler: true,
  output: 'standalone',
  experimental: {
    agentFeedback: true,
  },
  outputFileTracingIncludes: {
    '/icon': ['./src/shared/assets/app-icon-solid.png'],
    '/icon/[size]': ['./src/shared/assets/app-icon.png'],
    '/apple-icon': ['./src/shared/assets/app-icon.png'],
    '/apple-touch-icon/[size]': ['./src/shared/assets/app-icon.png'],
    '/apple-startup/[size]': ['./src/shared/assets/app-icon.png'],
    '/logo.jpg': ['./src/shared/assets/app-icon.png'],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders({ dev: process.env.NODE_ENV === 'development' }),
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
