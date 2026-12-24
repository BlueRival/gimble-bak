import { Capabilities, CrmError, ObjectType, Operation } from '@gimble/server';
import { describe, expect, test } from 'vitest';
import { unlistedCalls, unlistedProblems, unusedOperations } from '../../../src/testkit/generic-client.js';
import type { CallOf, Ended } from '../../../src/testkit/run-call.js';
import { features } from '../../testkit/mock-connector.js';

const listing = (operations: readonly string[]) =>
  Capabilities.parse({ objects: { company: { ...features(), operations } } });
const none = Capabilities.parse({ objects: {} });
const pairs = (capabilities: Capabilities) =>
  unlistedCalls(capabilities).map(({ objectType, operation }) => `${objectType}.${operation}`);
const error = (code: string) => CrmError.parse({ code, message: 'Example.', retryable: false, reference: 'r-1' });

describe('unlistedCalls', () => {
  test('calls every operation of every object when nothing is listed, and only operations an object has', () => {
    const called = pairs(none);
    expect(called).toHaveLength(74);
    expect(called.filter((pair) => pair.endsWith('.convert'))).toEqual(['lead.convert']);
    expect(called.filter((pair) => /^(user|pipeline)\.(create|update)$/.test(pair))).toEqual([]);
  });

  test('leaves out the operations that are listed', () => {
    const called = pairs(listing(['get', 'list']));
    expect(called.filter((pair) => pair.startsWith('company.'))).toEqual([
      'company.create',
      'company.update',
      'company.delete',
      'company.search',
      'company.list_deleted',
    ]);
  });

  test('gives update the same values as create, under an id', () => {
    const company = unlistedCalls(none).filter(({ objectType }) => objectType === 'company');
    const input = (operation: string) => company.find((call) => call.operation === operation)?.input;
    expect(input('update')).toEqual({ id: 'x-0', changes: input('create') });
  });
});

describe('unusedOperations', () => {
  test('names the listed operations no call uses, in the order of the model', () => {
    const used = [{ objectType: 'company' as const, operation: 'get' as const }];
    expect(unusedOperations(listing(['search', 'get', 'create']), used)).toEqual([
      { objectType: 'company', operations: ['search', 'create'] },
    ]);
  });

  test('finds nothing when every listed operation is used', () => {
    expect(unusedOperations(listing(['get']), [{ objectType: 'company', operation: 'get' }])).toEqual([]);
    expect(unusedOperations(none, [])).toEqual([]);
  });
});

describe('unlistedProblems', () => {
  const unsupported = { ok: false as const, error: error('unsupported') };
  const onlyCompanies = Capabilities.parse({
    objects: Object.fromEntries(
      ObjectType.options
        .filter((type) => type !== 'company')
        .map((type) => [type, { ...features(), operations: Operation.options }]),
    ),
  });

  test('passes calls that return unsupported and send no request', async () => {
    expect(
      await unlistedProblems(
        none,
        async () => unsupported,
        () => 0,
      ),
    ).toEqual([]);
  });

  test('fails a request, a success, another error and an input that does not fit, on its object', async () => {
    const ended: Readonly<Record<string, Ended>> = {
      get: { ok: true, value: null },
      list: { ok: false, error: error('not_found') },
      search: 'its input does not fit.',
    };
    let sent = 0;
    const run = async ({ operation }: CallOf) => {
      if (operation === 'create') sent += 2;
      return ended[operation] ?? unsupported;
    };
    const problems = await unlistedProblems(onlyCompanies, run, () => sent);
    expect(problems.every(({ objectType }) => objectType === 'company')).toBe(true);
    expect(problems.map(({ message }) => message.replace(' is not in capabilities(), and', ':'))).toEqual([
      'list: it should return unsupported and returned not_found ("Example.").',
      'get: it should return unsupported and succeeded.',
      'create: it should send no request and sent 2.',
      'search: its input does not fit.',
    ]);
  });
});
