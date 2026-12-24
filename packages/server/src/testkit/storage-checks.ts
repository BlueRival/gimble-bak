import { randomUUID } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import type { Entry, Storage } from '../app.js';

/** One rule that every storage keeps. `run` rejects with what is wrong. */
export interface StorageCheck {
  readonly name: string;
  readonly run: (storage: Storage) => Promise<void>;
}

const early = '1970-01-01T00:00:00.000Z';
const later = '2026-01-31T09:00:00.000Z';

/** An entry that no other test has, so the checks can run on a database that holds others. */
const entryOf = (more: Partial<Entry> = {}): Entry => ({
  collection: 'connection',
  id: randomUUID(),
  owner: randomUUID(),
  value: 'first',
  dueAt: later,
  ...more,
});

function must(holds: boolean, otherwise: string): void {
  if (!holds) throw new Error(otherwise);
}

const same = (a: Entry | undefined, b: Entry) =>
  a !== undefined &&
  [a.collection, a.id, a.owner, a.value, a.dueAt].join('\n') ===
    [b.collection, b.id, b.owner, b.value, b.dueAt].join('\n');

/** An entry that is in the storage. */
async function added(storage: Storage, more: Partial<Entry> = {}): Promise<Entry> {
  const entry = entryOf(more);
  must(await storage.insert(entry), 'insert gave false for a new key.');
  return entry;
}

async function insertsOnce(storage: Storage) {
  const entry = await added(storage, { value: 'x'.repeat(100_000) });
  must(same(await storage.read(entry), entry), 'read did not give what insert added, a value of 100,000 characters.');
  must(!(await storage.insert({ ...entry, value: 'second' })), 'insert gave true for a key that is taken.');
  must(same(await storage.read(entry), entry), 'insert changed an entry whose key is taken.');
  must(await storage.insert({ ...entry, collection: 'setup' }), 'The same id in another collection counts as taken.');
}

async function changes(storage: Storage) {
  const entry = await added(storage);
  const next = { value: 'second', dueAt: early };
  let seen: Entry | undefined;
  const work = async (current: Entry) => {
    seen = current;
    return Promise.resolve(next);
  };
  must(await storage.change(entry, work), 'change gave false for an entry that exists.');
  must(same(seen, entry), 'change did not give the current entry to work.');
  must(same(await storage.read(entry), { ...entry, ...next }), 'read did not give what change saved.');
  must(await storage.change(entry, async () => Promise.resolve(undefined)), 'change gave false for a deletion.');
  must((await storage.read(entry)) === undefined, 'An entry is still there after work gave undefined.');
}

async function leavesMissingAlone(storage: Storage) {
  let ran = false;
  const work = async () => {
    ran = true;
    return Promise.resolve({ value: 'x', dueAt: later });
  };
  const entry = entryOf();
  must(!(await storage.change(entry, work)), 'change gave true for an entry that does not exist.');
  must(!ran, 'change ran work for an entry that does not exist.');
  must((await storage.read(entry)) === undefined, 'change made an entry that did not exist.');
}

async function keepsAfterError(storage: Storage) {
  const entry = await added(storage);
  const broken = new Error('Broken on purpose.');
  let runs = 0;
  const work = async () => {
    runs += 1;
    return Promise.reject(broken);
  };
  let given: Error | undefined;
  try {
    await storage.change(entry, work);
  } catch (error) {
    given = error instanceof Error ? error : undefined;
  }
  must(given === broken, 'change did not reject with the error of work.');
  must(runs === 1, `change ran work ${String(runs)} times after an error.`);
  must(same(await storage.read(entry), entry), 'change saved something although work failed.');
}

const writers = 5;

async function changesOneAtATime(storage: Storage) {
  const entry = await added(storage, { value: '' });
  const work = async ({ value }: Entry) => {
    // Long enough for the others to read the same value, when nothing holds them back.
    for (let turn = 0; turn < 20; turn += 1) await setImmediate();
    return { value: `${value}x`, dueAt: later };
  };
  await Promise.all(Array.from({ length: writers }, async () => storage.change(entry, work)));
  const kept = (await storage.read(entry))?.value.length ?? 0;
  must(kept === writers, `${String(writers)} changes at once kept ${String(kept)} of their results.`);
}

async function listsByOwner(storage: Storage) {
  const owner = randomUUID();
  const [first, second, third] = [`a${randomUUID()}`, `b${randomUUID()}`, `c${randomUUID()}`] as const;
  for (const id of [third, second, first]) await added(storage, { id, owner });
  await added(storage);
  await added(storage, { owner, collection: 'setup' });
  const query = { collection: 'connection', owner } as const;
  const start = await storage.list({ ...query, limit: 2 });
  must(start.map(({ id }) => id).join() === `${first},${second}`, 'list did not give the first two of an owner by id.');
  const rest = await storage.list({ ...query, limit: 2, after: second });
  must(rest.map(({ id }) => id).join() === third, 'list did not give what comes after an id.');
}

async function findsDue(storage: Storage) {
  const times = ['1970-01-01T00:00:00.001Z', '1970-01-01T00:00:00.002Z', '1970-01-01T00:00:00.003Z'] as const;
  const own: Entry[] = [];
  for (const dueAt of times.toReversed()) own.unshift(await added(storage, { dueAt }));
  const due = await storage.due({ collection: 'connection', before: times[2], limit: 1000 });
  const found = due.filter(({ id }) => own.some((one) => one.id === id)).map(({ dueAt }) => dueAt);
  must(found.join() === times.slice(0, 2).join(), 'due did not give the entries before a time, the earliest first.');
  const one = await storage.due({ collection: 'connection', before: later, limit: 1 });
  must(one.length === 1, 'due did not keep to its limit.');
  for (const entry of own) await storage.change(entry, async () => Promise.resolve(undefined));
}

/**
 * The rules of `Storage`, each with a check to run in a test of its own. They cannot check a lock that is lost while
 * the work runs, nor two processes: a package for a database tests those itself.
 */
export const storageChecks: readonly StorageCheck[] = [
  { name: 'adds an entry once, and gives it back as it was', run: insertsOnce },
  { name: 'saves what the work gives, and deletes on undefined', run: changes },
  { name: 'changes nothing when there is no entry', run: leavesMissingAlone },
  { name: 'keeps the entry, and does not try again, when the work fails', run: keepsAfterError },
  { name: 'makes changes of one entry one at a time', run: changesOneAtATime },
  { name: 'lists the entries of one owner by id', run: listsByOwner },
  { name: 'finds the entries that are due, the earliest first', run: findsDue },
];
