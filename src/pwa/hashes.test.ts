import { describe, expect, it } from 'vitest';

import { diffAssetHashes } from './hashes';

describe('diffAssetHashes', () => {
  it('находит новые, изменённые и удалённые пути', () => {
    expect(
      diffAssetHashes({ '/a.js': '1', '/b.css': '2', '/old.png': '3' }, { '/a.js': '1', '/b.css': '9', '/c.js': '4' }),
    ).toEqual({
      added: ['/c.js'],
      changed: ['/b.css'],
      removed: ['/old.png'],
    });
  });

  it('возвращает пустой diff, если снимки совпадают', () => {
    const files = { '/a.js': '1' };
    expect(diffAssetHashes(files, files)).toEqual({ added: [], changed: [], removed: [] });
  });
});
