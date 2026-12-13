import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { collectAssetHashes } from './generateAssetHashes';

describe('collectAssetHashes', () => {
  it('считает sha256 и URL для static и public', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'asset-hashes-'));
    const chunk = Buffer.from('chunk-bytes');
    const image = Buffer.from('image-bytes');

    await mkdir(path.join(root, '.next/static/chunks'), { recursive: true });
    await writeFile(path.join(root, '.next/BUILD_ID'), 'build-1\n');
    await writeFile(path.join(root, '.next/static/chunks/app.js'), chunk);
    await writeFile(path.join(root, '.next/static/chunks/app.js.map'), 'source-map');
    await mkdir(path.join(root, 'public'), { recursive: true });
    await writeFile(path.join(root, 'public/sw.js'), 'ignored');
    await writeFile(path.join(root, 'public/logo.svg'), image);

    const manifest = await collectAssetHashes(root);

    expect(manifest).toEqual({
      version: 1,
      buildId: 'build-1',
      files: {
        '/_next/static/chunks/app.js': createHash('sha256').update(chunk).digest('hex'),
        '/logo.svg': createHash('sha256').update(image).digest('hex'),
      },
    });
  });
});
