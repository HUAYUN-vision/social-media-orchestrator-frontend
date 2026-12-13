import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { collectAssetHashes, writeAssetHashes } from './generateAssetHashes';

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

describe('writeAssetHashes', () => {
  it('пишет манифест в .next и копирует его в standalone', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'asset-hashes-'));
    await mkdir(path.join(root, '.next/static/chunks'), { recursive: true });
    await mkdir(path.join(root, '.next/standalone'), { recursive: true });
    await writeFile(path.join(root, '.next/BUILD_ID'), 'build-1\n');
    await writeFile(path.join(root, '.next/static/chunks/app.js'), 'chunk');
    await mkdir(path.join(root, 'public'), { recursive: true });

    await writeAssetHashes(root);

    const primary = await readFile(path.join(root, '.next/asset-hashes.json'), 'utf8');
    const standalone = await readFile(path.join(root, '.next/standalone/.next/asset-hashes.json'), 'utf8');
    expect(standalone).toBe(primary);
    expect(JSON.parse(primary)).toMatchObject({ version: 1, buildId: 'build-1' });
  });

  it('без standalone оставляет только .next/asset-hashes.json', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'asset-hashes-'));
    await mkdir(path.join(root, '.next/static'), { recursive: true });
    await writeFile(path.join(root, '.next/BUILD_ID'), 'build-2\n');
    await mkdir(path.join(root, 'public'), { recursive: true });

    await writeAssetHashes(root);

    const primary = await readFile(path.join(root, '.next/asset-hashes.json'), 'utf8');
    expect(JSON.parse(primary)).toMatchObject({ buildId: 'build-2' });
    await expect(readFile(path.join(root, '.next/standalone/.next/asset-hashes.json'), 'utf8')).rejects.toThrow();
  });
});
