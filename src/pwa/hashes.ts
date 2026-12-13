export type AssetHashManifest = {
  version: 1;
  buildId: string;
  files: Record<string, string>;
};

export type AssetHashDiff = {
  added: string[];
  changed: string[];
  removed: string[];
};

/** Сравнивает локальный снимок хешей с манифестом сервера. */
export function diffAssetHashes(local: Record<string, string>, remote: Record<string, string>): AssetHashDiff {
  const added: string[] = [];
  const changed: string[] = [];
  const removed: string[] = [];

  for (const [filePath, hash] of Object.entries(remote)) {
    const previous = local[filePath];
    if (previous === undefined) added.push(filePath);
    else if (previous !== hash) changed.push(filePath);
  }

  for (const filePath of Object.keys(local)) {
    if (remote[filePath] === undefined) removed.push(filePath);
  }

  added.sort();
  changed.sort();
  removed.sort();
  return { added, changed, removed };
}
