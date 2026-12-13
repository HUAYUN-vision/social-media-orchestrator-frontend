/**
 * Портретные экраны, которые Safari сообщает в `device-width` / `device-height`.
 * Ландшафт — те же устройства с обменянными сторонами.
 * iOS берёт splash только если media совпало и PNG ровно CSS × pixel ratio.
 */
const APPLE_SPLASH_DEVICES = [
  { width: 440, height: 956, ratio: 3 },
  { width: 430, height: 932, ratio: 3 },
  { width: 428, height: 926, ratio: 3 },
  { width: 420, height: 912, ratio: 3 },
  { width: 414, height: 896, ratio: 3 },
  { width: 414, height: 896, ratio: 2 },
  { width: 414, height: 736, ratio: 3 },
  { width: 402, height: 874, ratio: 3 },
  { width: 393, height: 852, ratio: 3 },
  { width: 390, height: 844, ratio: 3 },
  { width: 375, height: 812, ratio: 3 },
  { width: 375, height: 667, ratio: 2 },
  { width: 320, height: 568, ratio: 2 },
  { width: 1032, height: 1376, ratio: 2 },
  { width: 1024, height: 1366, ratio: 2 },
  { width: 834, height: 1210, ratio: 2 },
  { width: 834, height: 1194, ratio: 2 },
  { width: 834, height: 1112, ratio: 2 },
  { width: 820, height: 1180, ratio: 2 },
  { width: 810, height: 1080, ratio: 2 },
  { width: 768, height: 1024, ratio: 2 },
  { width: 744, height: 1133, ratio: 2 },
] as const;

/** 180×180 уже отдаёт файл `apple-icon.tsx`. Остальные размеры iPhone и iPad — отдельные теги. */
export const APPLE_TOUCH_ICON_SIZES = [60, 76, 120, 152, 167, 180] as const;

export type AppleSplashLink = {
  url: string;
  media: string;
  pixelWidth: number;
  pixelHeight: number;
};

const ORIENTATIONS = ['portrait', 'landscape'] as const;

export function appleSplashLinks(): AppleSplashLink[] {
  const links: AppleSplashLink[] = [];

  for (const device of APPLE_SPLASH_DEVICES) {
    for (const orientation of ORIENTATIONS) {
      const cssWidth = orientation === 'portrait' ? device.width : device.height;
      const cssHeight = orientation === 'portrait' ? device.height : device.width;
      const pixelWidth = cssWidth * device.ratio;
      const pixelHeight = cssHeight * device.ratio;
      links.push({
        url: `/apple-startup/${pixelWidth}x${pixelHeight}`,
        media: `screen and (device-width: ${cssWidth}px) and (device-height: ${cssHeight}px) and (-webkit-device-pixel-ratio: ${device.ratio}) and (orientation: ${orientation})`,
        pixelWidth,
        pixelHeight,
      });
    }
  }

  return links;
}

const APPLE_STARTUP_SIZES = new Set(appleSplashLinks().map((link) => `${link.pixelWidth}x${link.pixelHeight}`));

export function parseAppleStartupSize(raw: string): { width: number; height: number } | null {
  const match = /^(\d+)x(\d+)$/.exec(raw);
  if (!match || !APPLE_STARTUP_SIZES.has(raw)) return null;
  return { width: Number(match[1]), height: Number(match[2]) };
}

const TOUCH_ICON_SIZE_SET = new Set<number>(APPLE_TOUCH_ICON_SIZES);

export function parseAppleTouchIconSize(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const size = Number(raw);
  return TOUCH_ICON_SIZE_SET.has(size) ? size : null;
}

export function appleTouchIconLinks(): { url: string; sizes: string; type: 'image/png' }[] {
  return APPLE_TOUCH_ICON_SIZES.map((size) => ({
    url: size === 180 ? '/apple-icon' : `/apple-touch-icon/${size}`,
    sizes: `${size}x${size}`,
    type: 'image/png',
  }));
}
