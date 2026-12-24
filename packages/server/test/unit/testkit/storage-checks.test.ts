import { describe, expect, it } from 'vitest';
import type { Storage } from '../../../src/app.js';
import { storageChecks } from '../../../src/testkit/storage-checks.js';
import { memoryStorage } from '../../support/memory-storage.js';

const failed = async (storage: Storage) => {
  const names: string[] = [];
  for (const { name, run } of storageChecks) await run(storage).catch(() => names.push(name));
  return names;
};

describe('storageChecks', () => {
  it.each(storageChecks)('pass a correct storage: $name', async ({ run }) => {
    await expect(run(memoryStorage().storage)).resolves.toBeUndefined();
  });

  it('refuse a storage without a lock', async () => {
    expect(await failed(memoryStorage({ locks: false }).storage)).toEqual(['makes changes of one entry one at a time']);
  });

  it('refuse a storage that tries the work again, and one that overwrites', async () => {
    const { storage } = memoryStorage();
    const again: Storage = {
      ...storage,
      change: async (key, work) => storage.change(key, work).catch(async () => storage.change(key, work)),
    };
    expect(await failed(again)).toEqual(['keeps the entry, and does not try again, when the work fails']);
    const { storage: other } = memoryStorage();
    const overwrites: Storage = {
      ...other,
      insert: async (entry) => {
        if (await other.insert(entry)) return true;
        return other.change(entry, async () => Promise.resolve(entry));
      },
    };
    expect(await failed(overwrites)).toEqual(['adds an entry once, and gives it back as it was']);
  });

  it('refuse a storage that runs the work for an entry that does not exist', async () => {
    const { storage } = memoryStorage();
    const invents: Storage = {
      ...storage,
      change: async (key, work) => {
        if (await storage.change(key, work)) return true;
        const content = await work({ ...key, owner: '', value: '', dueAt: '' });
        return content !== undefined && storage.insert({ ...key, owner: '', ...content });
      },
    };
    expect(await failed(invents)).toEqual(['changes nothing when there is no entry']);
  });
});
