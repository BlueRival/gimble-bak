import { timingSafeEqual } from 'node:crypto';

/** Whether two secrets or signatures are the same, in a time that does not tell how much of them is. */
export function sameSecret(given: string, expected: string): boolean {
  const [one, other] = [Buffer.from(given), Buffer.from(expected)];
  return one.length === other.length && timingSafeEqual(one, other);
}
