import { publicImageCache } from '@/shared/config/cache-headers';
import { renderAppIcon } from '@/shared/lib/icon';

export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default async function AppleIcon() {
  const png = await renderAppIcon(180);
  return new Response(Uint8Array.from(png), {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': publicImageCache },
  });
}
