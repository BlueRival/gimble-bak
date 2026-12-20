// Property tests (checklist E11) for every function that reads a value from outside: vendor bytes, cursors, saved
// connections and the limits an operator passes in. The seed is fixed, so a run is the same every time.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { LimitRule } from '../../../src/model/connection.js';
import { ConnectorId } from '../../../src/model/primitives.js';
import type { Target } from '../../../src/runtime/connect.js';
import { decodeCursor, encodeCursor, openCursor, wrapCursor } from '../../../src/runtime/cursor.js';
import { change } from '../../../src/runtime/manage.js';
import { decodeOpaque, encodeOpaque, parseInput, parseJson } from '../../../src/runtime/parse.js';
import { openConnection, saveConnection } from '../../../src/runtime/saved.js';
import { oauthConnection } from '../../samples/connections.js';
import { mockConnector } from '../../support/mock-connector.js';

const runs = { seed: 20261220, numRuns: 200 };
const text = fc.string({ unit: 'binary', maxLength: 60 });
const json = fc.jsonValue({ maxDepth: 3 });
const object = fc.dictionary(fc.string({ maxLength: 8 }), json, { maxKeys: 5 });
/** Compares as JSON text, the form these values travel in, so -0 and 0 count as the same. */
const same = (parsed: { readonly ok: boolean; readonly value?: z.core.util.JSONType }, value: fc.JsonValue) => {
  expect(parsed.ok).toBe(true);
  expect(JSON.stringify(parsed.value)).toBe(JSON.stringify(value));
};

describe('parseJson and parseInput', () => {
  it('give back any JSON value unchanged, and refuse with an issue what is not JSON, never throwing', async () => {
    await fc.assert(
      fc.property(json, (value) => {
        same(parseJson(JSON.stringify(value), z.json()), value);
        same(parseInput(value, z.json()), value);
      }),
      runs,
    );
    await fc.assert(
      fc.property(text, (bytes) => {
        const parsed = parseJson(bytes, z.json());
        expect(parsed.ok).toBe(isJson(bytes));
        if (!parsed.ok) expect(parsed.issues.length).toBeGreaterThan(0);
      }),
      runs,
    );
  });

  it('report every issue with the path of the value that is wrong', async () => {
    const schema = z.array(z.strictObject({ n: z.number().int() }));
    await fc.assert(
      fc.property(fc.array(fc.oneof(fc.integer(), fc.string({ maxLength: 3 })), { maxLength: 6 }), (values) => {
        const parsed = parseJson(JSON.stringify(values.map((n) => ({ n }))), schema);
        const wrong = values.flatMap((value, index) => (typeof value === 'string' ? [`${String(index)}.n`] : []));
        expect(parsed.ok ? [] : parsed.issues.map(({ path }) => path)).toEqual(wrong);
      }),
      runs,
    );
  });
});

function isJson(bytes: string): boolean {
  try {
    JSON.parse(bytes);
    return true;
  } catch {
    return false;
  }
}

describe('opaque values', () => {
  it('give back any JSON object they packed, and refuse any other text without throwing', async () => {
    await fc.assert(
      fc.property(object, (value) => {
        same(decodeOpaque(encodeOpaque(value), z.json()), value);
      }),
      runs,
    );
    await fc.assert(
      fc.property(text, (bytes) => {
        expect(decodeOpaque(bytes, z.strictObject({ v: z.literal(1) })).ok).toBe(false);
      }),
      runs,
    );
  });
});

describe('cursors', () => {
  const owner = fc.record({ connector: fc.string({ maxLength: 10 }), operation: fc.string({ maxLength: 10 }) });
  const next = fc.string({ minLength: 1, maxLength: 40 });

  it('give back the version and position to the call that made them, and to no other', async () => {
    await fc.assert(
      fc.property(owner, fc.string({ maxLength: 6 }), next, (mine, version, position) => {
        const cursor = wrapCursor(mine, version, position);
        expect(openCursor(mine, cursor)).toEqual({ ok: true, value: { version, next: position } });
        expect(openCursor({ ...mine, connector: `${mine.connector}x` }, cursor).ok).toBe(false);
        expect(openCursor({ ...mine, operation: `${mine.operation}x` }, cursor).ok).toBe(false);
      }),
      runs,
    );
  });

  it('refuse any text that is not a cursor with validation_failed, never throwing', async () => {
    await fc.assert(
      fc.property(text, (bytes) => {
        const opened = openCursor({ connector: 'c', operation: 'list' }, bytes);
        expect(opened).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
        expect(decodeCursor(bytes, z.strictObject({ page: z.int() }))).toMatchObject({ ok: false });
      }),
      runs,
    );
  });

  it('give back every field a connector packed into one position', async () => {
    const fields = fc.record({ page: fc.integer(), after: fc.string({ maxLength: 20 }) });
    const schema = z.strictObject({ page: z.int(), after: z.string() });
    await fc.assert(
      fc.property(fields, (value) => {
        const opened = decodeCursor(encodeCursor(value), schema);
        expect(opened).toMatchObject({ ok: true });
        expect(JSON.stringify(opened.ok ? opened.value : null)).toBe(JSON.stringify(value));
      }),
      runs,
    );
  });
});

describe('saved connections', () => {
  it('open only what was saved, for its own connector, and refuse any other text without throwing', async () => {
    const saved = saveConnection(oauthConnection());
    const { connectorId } = oauthConnection();
    expect(openConnection(saved, connectorId)).toEqual({ ok: true, value: oauthConnection() });
    await fc.assert(
      fc.property(fc.stringMatching(/^[a-z][a-z0-9-]{1,39}$/), (other) => {
        expect(openConnection(saved, ConnectorId.parse(other)).ok).toBe(other === connectorId);
      }),
      runs,
    );
    await fc.assert(
      fc.property(text, (bytes) => {
        expect(openConnection(bytes, oauthConnection().connectorId)).toMatchObject({ ok: false });
      }),
      runs,
    );
  });
});

describe('limits the operator passes in', () => {
  const target: Target = { connector: mockConnector(), options: {} };
  const connection = saveConnection(oauthConnection());
  const rule = fc.record({
    kind: fc.constantFrom('rate', 'concurrency', 'daily_quota'),
    scope: fc.constantFrom('tenant', 'grant', 'app'),
    limit: fc.integer({ min: -2, max: 5 }),
    windowMs: fc.integer({ min: -2, max: 5 }),
  });
  type Rule = typeof rule extends fc.Arbitrary<infer T> ? T : never;
  const asRule = ({ kind, scope, limit, windowMs }: Rule): LimitRule =>
    kind === 'rate' ? { kind, scope, limit, windowMs } : { kind, scope, limit };

  it('are kept when every rule is valid, and refused with the path of each wrong number otherwise', async () => {
    await fc.assert(
      fc.property(fc.array(rule, { maxLength: 4 }), (rules) => {
        const limits = rules.map(asRule);
        const wrong = limits.flatMap((limit, index) => [
          ...(limit.limit > 0 ? [] : [`limits.${String(index)}.limit`]),
          ...(limit.kind !== 'rate' || limit.windowMs > 0 ? [] : [`limits.${String(index)}.windowMs`]),
        ]);
        const changed = change({ ...target, connection, limits });
        const paths = changed.ok ? [] : (changed.error.issues ?? []).map(({ path }) => path);
        expect(paths).toEqual(wrong);
      }),
      runs,
    );
  });
});
