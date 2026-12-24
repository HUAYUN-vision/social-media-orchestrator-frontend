import type { ReactNode } from 'react';

import { appleSplashLinks, appleTouchIconLinks } from '@/shared/config/apple-splash';

/**
 * Экран запуска iOS читает только разметку из `<head>` на момент «На экран Домой».
 * `generateMetadata` с `headers()` стримится в `<body>`. Next переносит в head
 * `icon` и `apple-touch-icon`, но не `apple-touch-startup-image` и не
 * `apple-mobile-web-app-capable`. Без capable в head splash не включается.
 */
export function AppleLaunchHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <head>
      {children}
      <meta name="mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-title" content={title} />
      <meta name="apple-mobile-web-app-status-bar-style" content="default" />
      <link rel="manifest" href="/manifest.webmanifest" />
      {appleTouchIconLinks().map((icon) => (
        <link key={icon.sizes} rel="apple-touch-icon" href={icon.url} sizes={icon.sizes} type={icon.type} />
      ))}
      {appleSplashLinks().map((splash) => (
        <link key={splash.media} rel="apple-touch-startup-image" href={splash.url} media={splash.media} />
      ))}
    </head>
  );
}
