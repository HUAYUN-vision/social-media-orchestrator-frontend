import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { type AssetHashManifest } from './hashes';

const SKIP_BASENAMES = new Set(['sw.js', '.DS_Store']);

async function walkFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walkFiles(fullPath)));
    else if (entry.isFile()) out.push(fullPath);
  }
  return out;
}

function toUrlPath(urlPrefix: string, relativePath: string): string {
  const normalized = relativePath.split(path.sep).join('/');
  const joined = `${urlPrefix}/${normalized}`.replaceAll(/\/{2,}/g, '/');
  return joined.startsWith('/') ? joined : `/${joined}`;
}

async function hashDirectory(absDir: string, urlPrefix: string, files: Record<string, string>): Promise<void> {
  try {
    await fs.access(absDir);
  } catch {
    return;
  }

  for (const filePath of await walkFiles(absDir)) {
    if (filePath.endsWith('.map')) continue;
    if (SKIP_BASENAMES.has(path.basename(filePath))) continue;
    const rel = path.relative(absDir, filePath);
    const url = toUrlPath(urlPrefix, rel);
    const bytes = await fs.readFile(filePath);
    files[url] = createHash('sha256').update(bytes).digest('hex');
  }
}

export async function collectAssetHashes(rootDir: string): Promise<AssetHashManifest> {
  const buildId = (await fs.readFile(path.join(rootDir, '.next/BUILD_ID'), 'utf8')).trim();
  const files: Record<string, string> = {};

  await hashDirectory(path.join(rootDir, '.next/static'), '/_next/static', files);
  await hashDirectory(path.join(rootDir, 'public'), '', files);

  return { version: 1, buildId, files };
}

export async function writeAssetHashes(rootDir: string): Promise<AssetHashManifest> {
  const manifest = await collectAssetHashes(rootDir);
  const sorted = Object.keys(manifest.files)
    .sort()
    .reduce<Record<string, string>>((acc, key) => {
      const hash = manifest.files[key];
      if (hash !== undefined) acc[key] = hash;
      return acc;
    }, {});
  const payload: AssetHashManifest = { ...manifest, files: sorted };
  const body = `${JSON.stringify(payload, null, 2)}\n`;
  await fs.writeFile(path.join(rootDir, '.next/asset-hashes.json'), body);
  await mirrorAssetHashesToStandalone(rootDir, body);
  return payload;
}

/** Standalone-сервер меняет cwd на `.next/standalone` и читает манифест оттуда. */
async function mirrorAssetHashesToStandalone(rootDir: string, body: string): Promise<void> {
  const standaloneDir = path.join(rootDir, '.next', 'standalone');
  try {
    await fs.access(standaloneDir);
  } catch {
    return;
  }

  const targetDir = path.join(standaloneDir, '.next');
  await fs.mkdir(targetDir, { recursive: true });
  await fs.writeFile(path.join(targetDir, 'asset-hashes.json'), body);
}
