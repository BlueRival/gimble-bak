import type { UpdateConnection } from '../../src/runtime/grant.js';

/** The table of an application that holds one saved connection. Its `update` runs one at a time. */
export function mockStore(initial: string) {
  let saved = initial;
  let last: Promise<string | undefined> = Promise.resolve(undefined);
  let updates = 0;
  let failures = 0;
  let runs = 1;

  const locked = async (work: (current: string) => Promise<string>): Promise<string> => {
    updates += 1;
    let next = await work(saved);
    for (let run = 1; run < runs; run += 1) next = await work(saved);
    if (failures > 0) {
      failures -= 1;
      throw new Error('The database is down');
    }
    saved = next;
    return saved;
  };
  const update: UpdateConnection = (work) => {
    const mine = last.then(() => locked(work));
    last = mine.catch(() => undefined);
    return mine;
  };
  return {
    update,
    saved: () => saved,
    replace: (value: string) => {
      saved = value;
    },
    updates: () => updates,
    /** The next save fails after `work` has run. */
    failNextSave: () => {
      failures = 1;
    },
    /** Runs `work` this many times for each update, like a transaction that is tried again. */
    runWork: (times: number) => {
      runs = times;
    },
  };
}
