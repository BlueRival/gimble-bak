import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { ConnectorId } from '../../../src/model/primitives.js';
import { decodeCursor, encodeCursor, openCursor, wrapCursor } from '../../../src/runtime/cursor.js';
import { parseInput } from '../../../src/runtime/parse.js';
import { openConnection, saveConnection } from '../../../src/runtime/saved.js';
import { oauthConnection } from '../../samples/connections.js';

const acme = ConnectorId.parse('acme-crm');
const refused = { ok: false, error: { code: 'validation_failed', retryable: false } };

describe('saved connections', () => {
  const saved = saveConnection(oauthConnection());

  test('a saved connection opens to the same data', () => {
    expect(openConnection(saved, acme)).toEqual({ ok: true, value: oauthConnection() });
  });

  test.each([
    ['empty', ''],
    ['cut short', saved.slice(0, -20)],
    ['not encoded', '{"format":1}'],
    ['of another shape', Buffer.from('{"format":1}').toString('base64url')],
    ['of a later format', Buffer.from(JSON.stringify({ ...oauthConnection(), format: 2 })).toString('base64url')],
  ])('a value that is %s is refused', (_case, value) => {
    expect(openConnection(value, acme)).toMatchObject(refused);
  });

  test('a connection of another connector is refused without naming either', () => {
    const result = openConnection(saved, ConnectorId.parse('other-crm'));

    expect(result).toMatchObject(refused);
    expect(JSON.stringify(result)).not.toMatch(/acme|other-crm/);
  });
});

describe('cursors', () => {
  const owner = { connector: 'acme-crm', operation: 'contact.list' };
  const cursor = wrapCursor(owner, 'v1', 'page-2');

  test('a cursor comes back with the version that made it', () => {
    expect(openCursor(owner, cursor)).toEqual({ ok: true, value: { version: 'v1', next: 'page-2' } });
  });

  test.each([
    ['another connector', { ...owner, connector: 'other-crm' }, cursor],
    ['another operation', { ...owner, operation: 'deal.list' }, cursor],
    ['nothing at all', owner, 'page-2'],
  ])('a cursor of %s is refused', (_case, caller, text) => {
    expect(openCursor(caller, text)).toMatchObject(refused);
  });

  test('a position of several parts survives the trip, and another shape is refused', () => {
    const text = encodeCursor({ offset: 20, after: 'x' });

    expect(decodeCursor(text, z.strictObject({ offset: z.number(), after: z.string() }))).toMatchObject({ ok: true });
    expect(decodeCursor(text, z.strictObject({ page: z.number() }))).toMatchObject(refused);
  });
});

describe('input of the application', () => {
  const schema = z.strictObject({ name: z.string(), note: z.string().exactOptional() });

  test('a property set to undefined counts as absent', () => {
    const parsed = parseInput({ name: 'A', note: undefined }, z.any().pipe(schema));
    expect(parsed).toEqual({ ok: true, value: { name: 'A' } });
  });

  test('a wrong value is reported with its path, and a value JSON cannot hold is refused', () => {
    const anything = z.any().pipe(z.strictObject({ emails: z.array(z.strictObject({ address: z.string() })) }));

    const wrong = parseInput({ emails: [{ address: 1 }] }, anything);
    expect(wrong).toMatchObject({ issues: [{ path: 'emails.0.address' }] });
    expect(parseInput(undefined, anything).ok).toBe(false);
    expect(parseInput({ emails: 1n }, anything).ok).toBe(false);
  });
});
