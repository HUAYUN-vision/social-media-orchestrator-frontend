// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { drivePart } from './google-drive';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('recovers a lost Drive acknowledgement and sends only the missing bytes', async () => {
  for (const key of ['CLIENT_ID', 'CLIENT_SECRET', 'REFRESH_TOKEN']) vi.stubEnv('MEDIA_DRIVE_' + key, 'test');
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ access_token: 'test', expires_in: 3600 }))
    .mockRejectedValueOnce(Error('timeout'))
    .mockResolvedValueOnce(new Response(null, { status: 308, headers: { Range: 'bytes=0-262143' } }))
    .mockResolvedValueOnce(Response.json({ id: 'file', size: '524288' }));
  vi.stubGlobal('fetch', request);
  await drivePart('https://www.googleapis.com/upload/test', 'file', 0, 524288, new Uint8Array(524288));
  const uploads = request.mock.calls.slice(1).map(([, init]) => new Headers(init?.headers).get('content-range'));
  expect(uploads).toEqual(['bytes 0-524287/524288', 'bytes */524288', 'bytes 262144-524287/524288']);
});
