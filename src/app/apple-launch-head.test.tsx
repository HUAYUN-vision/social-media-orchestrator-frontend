/** @vitest-environment node */

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { appleSplashLinks, appleTouchIconLinks } from '@/shared/config/apple-splash';

import { AppleLaunchHead } from './apple-launch-head';

describe('AppleLaunchHead', () => {
  const html = renderToStaticMarkup(<AppleLaunchHead title="Social Media Orchestrator" />);

  it('держит capable, иконки и splash внутри head', () => {
    expect(html.startsWith('<head>')).toBe(true);
    expect(html.endsWith('</head>')).toBe(true);
    expect(html).toContain('<meta name="apple-mobile-web-app-capable" content="yes"/>');
    expect(html).toContain('<meta name="mobile-web-app-capable" content="yes"/>');
    expect(html).toContain('<meta name="apple-mobile-web-app-title" content="Social Media Orchestrator"/>');
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest"/>');
  });

  it('даёт каждый apple-touch-icon и каждый splash ровно один раз', () => {
    for (const icon of appleTouchIconLinks()) {
      expect(html).toContain(
        `<link rel="apple-touch-icon" href="${icon.url}" sizes="${icon.sizes}" type="${icon.type}"/>`,
      );
    }

    for (const splash of appleSplashLinks()) {
      expect(html).toContain(`<link rel="apple-touch-startup-image" href="${splash.url}" media="${splash.media}"/>`);
    }

    expect(html.match(/rel="apple-touch-startup-image"/g)).toHaveLength(appleSplashLinks().length);
  });
});
