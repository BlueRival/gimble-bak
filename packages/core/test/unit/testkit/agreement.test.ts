import { describe, expect, test } from 'vitest';
import { agreementFaults, type CaseRecord } from '../../../src/testkit/agreement.js';

const record = (id: string, keys: readonly string[]) => ({ id, keys, customFields: {} });
const get = (id: string, keys: readonly string[] = ['id', 'name']): CaseRecord => ({
  objectType: 'company',
  name: 'get',
  record: record(id, keys),
});

const pair = (first: readonly CaseRecord[], second: readonly CaseRecord[]) =>
  agreementFaults([
    { version: 'v1', records: first },
    { version: 'v2', records: second },
  ]);

describe('agreementFaults', () => {
  test('finds nothing when every version gives the same id and keys', () => {
    expect(pair([get('c-1')], [get('c-1')])).toEqual([]);
  });

  test('names a different id, with the version it was compared with', () => {
    expect(pair([get('c-1')], [get('c-2')])).toEqual([
      {
        version: 'v2',
        objectType: 'company',
        message:
          'Version "v2", company case "get": its record\'s id should be "c-1", as in version "v1", and was "c-2".',
      },
    ]);
  });

  test('names the keys a version lacks and the keys it has too', () => {
    const [fault] = agreementFaults([
      { version: 'v1', records: [get('c-1', ['id', 'name', 'website'])] },
      { version: 'v2', records: [get('c-1', ['domain', 'id', 'name'])] },
    ]);
    expect(fault?.message).toBe(
      'Version "v2", company case "get": its record should have the field keys of version "v1", and it lacks website ' +
        'and has domain too.',
    );
  });

  test('reports a different id and different keys as two faults', () => {
    const faults = agreementFaults([
      { version: 'v1', records: [get('c-1', ['id', 'name'])] },
      { version: 'v2', records: [get('c-2', ['id'])] },
    ]);
    expect(faults.map(({ message }) => message.split(': ')[1])).toEqual([
      'its record\'s id should be "c-1", as in version "v1", and was "c-2".',
      'its record should have the field keys of version "v1", and it lacks name.',
    ]);
  });

  test('compares every later version with the first version that has the case', () => {
    const faults = agreementFaults([
      { version: 'v1', records: [] },
      { version: 'v2', records: [get('c-1')] },
      { version: 'v3', records: [get('c-1')] },
      { version: 'v4', records: [get('c-9')] },
    ]);
    expect(faults.map(({ version, message }) => [version, message.includes('version "v2"')])).toEqual([['v4', true]]);
  });

  test('compares only cases of the same object and name', () => {
    const contact: CaseRecord = { objectType: 'contact', name: 'get', record: record('p-1', ['id']) };
    const list: CaseRecord = { objectType: 'company', name: 'list', record: record('c-5', ['id']) };
    expect(pair([get('c-1')], [contact, list])).toEqual([]);
  });
});
