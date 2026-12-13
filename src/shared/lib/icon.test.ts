import { describe, expect, it } from 'vitest';

import { parseIconSize, renderAppIcon, renderFavicon } from './icon';

describe('parseIconSize', () => {
  it('принимает размеры из allowlist', () => {
    expect(parseIconSize('192')).toBe(192);
    expect(parseIconSize('32')).toBe(32);
  });

  it('отклоняет неизвестный или нечисловой размер', () => {
    expect(parseIconSize('13')).toBeNull();
    expect(parseIconSize('192px')).toBeNull();
    expect(parseIconSize('-32')).toBeNull();
  });
});

describe('renderAppIcon', () => {
  it('отдаёт PNG запрошенного размера', async () => {
    const png = await renderAppIcon(32);
    expect(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    const { default: sharp } = await import('sharp');
    const meta = await sharp(png).metadata();
    expect(meta.width).toBe(32);
    expect(meta.height).toBe(32);
    expect(meta.format).toBe('png');
  });

  it.each([32, 256] as const)('размер %i оставляет белое поле и держит знак в центре', async (size) => {
    const bounds = await inkBounds(await renderAppIcon(size));
    const minMargin = Math.floor(size * 0.1);

    expect(bounds.minX).toBeGreaterThanOrEqual(minMargin);
    expect(bounds.minY).toBeGreaterThanOrEqual(minMargin);
    expect(bounds.width - 1 - bounds.maxX).toBeGreaterThanOrEqual(minMargin);
    expect(bounds.height - 1 - bounds.maxY).toBeGreaterThanOrEqual(minMargin);
    expect(Math.abs((bounds.minX + bounds.maxX) / 2 - (size - 1) / 2)).toBeLessThanOrEqual(2);
    expect(Math.abs((bounds.minY + bounds.maxY) / 2 - (size - 1) / 2)).toBeLessThanOrEqual(2);
  });
});

describe('renderFavicon', () => {
  it('отдаёт прозрачный PNG без белого квадрата', async () => {
    const png = await renderFavicon(32);
    const { default: sharp } = await import('sharp');
    const meta = await sharp(png).metadata();
    expect(meta.width).toBe(32);
    expect(meta.height).toBe(32);
    expect(meta.hasAlpha).toBe(true);

    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(data[3]).toBe(0);
    const last = (info.width * info.height - 1) * info.channels;
    expect(data[last + 3]).toBe(0);

    let opaque = 0;
    for (let i = 3; i < data.length; i += info.channels) {
      if ((data[i] ?? 0) > 10) opaque += 1;
    }
    expect(opaque).toBeGreaterThan(20);
  });
});

async function inkBounds(png: Buffer) {
  const { default: sharp } = await import('sharp');
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels;
      const red = data[i] ?? 255;
      const green = data[i + 1] ?? 255;
      const blue = data[i + 2] ?? 255;
      const alpha = data[i + 3] ?? 0;
      const distanceFromWhite = Math.max(255 - red, 255 - green, 255 - blue);
      if (alpha > 10 && distanceFromWhite >= 24) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  return { minX, minY, maxX, maxY, width, height };
}
