import { z } from 'zod';
import type { JsonObject } from '../contract/json.js';
import { fail, type Outcome } from '../contract/outcome.js';
import { decodeOpaque, encodeOpaque } from './parse.js';

const CursorData = z.strictObject({
  v: z.literal(1),
  connector: z.string(),
  /** The connector version that made the cursor. The same version gets the next page. */
  version: z.string(),
  operation: z.string(),
  next: z.string().min(1),
});
type CursorData = z.infer<typeof CursorData>;

const badCursor = fail('validation_failed', 'This cursor does not belong to this call. Start again without a cursor.', {
  issues: [{ path: 'cursor', message: 'Pass the nextCursor of the page before, from the same method.' }],
});

/** What a cursor belongs to. */
export interface CursorOwner {
  readonly connector: string;
  readonly operation: string;
}

export function wrapCursor(owner: CursorOwner, version: string, next: string): string {
  return encodeOpaque({ v: 1, ...owner, version, next } satisfies CursorData);
}

export function openCursor(
  owner: CursorOwner,
  cursor: string,
): Outcome<{ readonly version: string; readonly next: string }> {
  const opened = decodeOpaque(cursor, CursorData);
  if (!opened.ok) return badCursor;
  const { connector, operation, version, next } = opened.value;
  if (connector !== owner.connector || operation !== owner.operation) return badCursor;
  return { ok: true, value: { version, next } };
}

/** Packs a position of several parts into one string, for a connector whose `nextCursor` needs more than one value. */
export function encodeCursor(fields: JsonObject): string {
  return encodeOpaque(fields);
}

/** Reads what `encodeCursor` made. */
export function decodeCursor<T>(cursor: string, schema: z.ZodType<T>): Outcome<T> {
  const opened = decodeOpaque(cursor, schema);
  return opened.ok ? opened : badCursor;
}
