// A seeded source of numbers: the same seed and name always give the same sequence. Never Math.random.

export interface Random {
  /** A whole number from 0 up to, not including, `below`. */
  readonly int: (below: number) => number;
  /** One entry of a list that is not empty. */
  readonly pick: <T>(list: readonly [T, ...T[]]) => T;
  readonly bool: () => boolean;
}

/** FNV-1a, 32 bits: turns a name into a starting state. */
function hash(text: string): number {
  let state = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    state = Math.imul(state ^ text.charCodeAt(index), 0x01000193) >>> 0;
  }
  return state;
}

/** A sequence for one seed and one name. Different names give sequences that do not follow each other. */
export function randomOf(seed: number, name: string): Random {
  // mulberry32: a small generator with a 32-bit state, good enough for test data.
  let state = hash(`${seed}/${name}`);
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 0x1_0000_0000;
  };
  const int = (below: number): number => Math.floor(next() * below);
  return {
    int,
    pick: <T>(list: readonly [T, ...T[]]): T => {
      const chosen = int(list.length);
      return list.reduce((kept, item, index) => (index === chosen ? item : kept), list[0]);
    },
    bool: () => next() < 0.5,
  };
}
