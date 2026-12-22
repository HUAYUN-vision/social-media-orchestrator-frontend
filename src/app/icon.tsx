import { publicImageCache } from '@/shared/config/cache-headers';
import { renderFavicon } from '@/shared/lib/icon';

export const size = { width: 32, height: 32 };
export const contentType = 'image/png';

export default async function Icon() {
  const png = await renderFavicon(32);
  return new Response(Uint8Array.from(png), {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': publicImageCache },
  });
}
