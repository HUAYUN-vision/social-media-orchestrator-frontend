import path from 'node:path';

import sharp from 'sharp';

export const ICON_SIZES = [16, 32, 48, 72, 96, 128, 144, 152, 180, 192, 256, 384, 512] as const;

export type IconSize = (typeof ICON_SIZES)[number];

const ICON_SIZE_SET = new Set<number>(ICON_SIZES);

export const APP_ICON_PATH = path.join(process.cwd(), 'src/shared/assets/app-icon.png');
export const APP_ICON_SOLID_PATH = path.join(process.cwd(), 'src/shared/assets/app-icon-solid.png');

export function parseIconSize(raw: string): IconSize | null {
  if (!/^\d+$/.test(raw)) return null;
  const size = Number(raw);
  return ICON_SIZE_SET.has(size) ? (size as IconSize) : null;
}

/** Доля холста под знак. Остальное — белое поле, одинаковое на всех размерах. */
const ICON_SCALE = 0.7;

const ICON_BACKGROUND = { r: 255, g: 255, b: 255, alpha: 1 } as const;
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 } as const;

function fitOnSquare(
  source: string | Buffer,
  size: number,
  background: { r: number; g: number; b: number; alpha: number },
) {
  const inner = Math.max(1, Math.round(size * ICON_SCALE));
  const margin = size - inner;
  const padStart = Math.floor(margin / 2);
  const padEnd = margin - padStart;

  return sharp(source)
    .resize(inner, inner, {
      fit: 'contain',
      background,
      kernel: 'lanczos3',
    })
    .extend({
      top: padStart,
      bottom: padEnd,
      left: padStart,
      right: padEnd,
      background,
    })
    .png();
}

export async function renderAppIcon(size: IconSize): Promise<Buffer> {
  const trimmed = await sharp(APP_ICON_PATH).trim({ threshold: 18 }).png().toBuffer();
  return fitOnSquare(trimmed, size, ICON_BACKGROUND).toBuffer();
}

/** Знак для вкладки: тот же отступ, но без белого квадрата. */
export async function renderFavicon(size: IconSize): Promise<Buffer> {
  return fitOnSquare(APP_ICON_SOLID_PATH, size, TRANSPARENT).toBuffer();
}
