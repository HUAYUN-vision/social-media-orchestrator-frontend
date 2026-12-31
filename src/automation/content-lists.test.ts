// @vitest-environment node
import { DatabaseSync } from 'node:sqlite';

import { expect, it } from 'vitest';

import { initLists, publishFromLists } from './content-lists';

it('shares queue order across concurrent sends, retries a failed attachment and consumes repeated references once', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec("CREATE TABLE users(id TEXT PRIMARY KEY);INSERT INTO users VALUES('user')");
    initLists(db);
    db.exec(
      "INSERT INTO content_lists VALUES('user','cities');INSERT INTO content_entries(owner,name,position,text,media,filename) VALUES('user','cities',1,'Paris',X'12','city.jpg'),('user','cities',2,'Berlin',NULL,NULL)",
    );
    const template = "[list('cities')] / [list('cities')]";
    const seen: string[] = [];
    async function send(remove: boolean) {
      await publishFromLists(db, 'user', template, remove, async (values, file) => {
        const city = values["list('cities')"]!;
        expect(file?.name).toBe(city === 'Paris' ? 'city.jpg' : undefined);
        seen.push(city);
      });
    }
    await expect(
      publishFromLists(db, 'user', template, true, async () => {
        throw Error('offline');
      }),
    ).rejects.toThrow('offline');
    await Promise.all([send(false), send(false), send(true), send(true)]);
    expect(seen).toEqual(['Paris', 'Berlin', 'Paris', 'Berlin']);
    await expect(send(false)).rejects.toThrow('empty');
  } finally {
    db.close();
  }
});
