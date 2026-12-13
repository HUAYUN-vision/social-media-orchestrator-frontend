import { writeAssetHashes } from '../src/pwa/generateAssetHashes';

async function main(): Promise<void> {
  const manifest = await writeAssetHashes(process.cwd());
  process.stdout.write(`Wrote .next/asset-hashes.json (${Object.keys(manifest.files).length} files)\n`);
}

void main();
