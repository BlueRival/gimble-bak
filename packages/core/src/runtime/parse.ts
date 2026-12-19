// The one place where a value of unknown type becomes a typed one. Everything goes through a schema here.
import type { z } from 'zod';
import type { Issue } from '../model/errors.js';

export type Parsed<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly Issue[] };

const notJson: Parsed<never> = { ok: false, issues: [{ path: '', message: 'This is not valid JSON.' }] };

export function parseJson<T>(text: string, schema: z.ZodType<T>): Parsed<T> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return notJson;
  }
  const result = schema.safeParse(value);
  if (result.success) return { ok: true, value: result.data };
  const issues = result.error.issues.map(({ path, message }) => ({ path: path.map(String).join('.'), message }));
  return { ok: false, issues };
}

/** JSON text, or undefined for a value JSON cannot hold, whatever the type of stringify says. */
function encoded(input: unknown): string | undefined {
  return JSON.stringify(input);
}

/**
 * Checks a value the application passed in. It goes through JSON first, so a property set to undefined counts as
 * absent and the result shares nothing with the original.
 */
export function parseInput<T, Input>(input: Input, schema: z.ZodType<T, Input>): Parsed<T> {
  try {
    const text = encoded(input);
    return text === undefined ? notJson : parseJson(text, schema);
  } catch {
    return notJson;
  }
}

/** Packs data into one opaque string. It is encoded, not encrypted. */
export function encodeOpaque(data: object): string {
  return Buffer.from(JSON.stringify(data)).toString('base64url');
}

export function decodeOpaque<T>(text: string, schema: z.ZodType<T>): Parsed<T> {
  return parseJson(Buffer.from(text, 'base64url').toString(), schema);
}
