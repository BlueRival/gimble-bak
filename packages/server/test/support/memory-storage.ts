import type { Entry, EntryContent, EntryKey, Storage } from '../../src/app.js';

const nameOf = ({ collection, id }: EntryKey) => `${collection}/${id}`;

/** A storage in memory. Without its lock it is one that a correct check must refuse. */
export function memoryStorage({ locks = true }: { readonly locks?: boolean } = {}) {
  const rows = new Map<string, Entry>();
  const last = new Map<string, Promise<boolean>>();
  const changeNow = async (key: EntryKey, work: (current: Entry) => Promise<EntryContent | undefined>) => {
    const current = rows.get(nameOf(key));
    if (current === undefined) return false;
    const next = await work(current);
    if (next === undefined) rows.delete(nameOf(key));
    else rows.set(nameOf(key), { ...current, value: next.value, dueAt: next.dueAt });
    return true;
  };
  const sorted = (collection: Entry['collection'], by: (entry: Entry) => string) =>
    [...rows.values()]
      .filter((entry) => entry.collection === collection)
      .toSorted((a, b) => (by(a) < by(b) ? -1 : Number(by(a) > by(b))));
  const storage: Storage = {
    insert: async (entry) => {
      if (rows.has(nameOf(entry))) return false;
      rows.set(nameOf(entry), entry);
      return true;
    },
    read: async (key) => rows.get(nameOf(key)),
    change: async (key, work) => {
      if (!locks) return changeNow(key, work);
      const before = last.get(nameOf(key)) ?? Promise.resolve(false);
      const mine = before.catch(() => false).then(async () => changeNow(key, work));
      last.set(nameOf(key), mine);
      return mine;
    },
    list: async ({ collection, owner, after = '', limit }) =>
      sorted(collection, ({ id }) => id)
        .filter((entry) => entry.owner === owner && entry.id > after)
        .slice(0, limit),
    due: async ({ collection, before, limit }) =>
      sorted(collection, ({ dueAt }) => dueAt)
        .filter(({ dueAt }) => dueAt < before)
        .slice(0, limit),
  };
  return { rows, storage };
}
