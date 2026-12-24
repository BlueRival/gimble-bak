import { type Crm, CrmError, type JsonObject, ObjectType, Operation, type Result } from '@gimble/server';
import { describe, expect, test, vi } from 'vitest';
import { checked } from '../../../src/testkit/live-run.js';
import { runLiveSuite } from '../../../src/testkit/live-suite.js';
import { type Faults, memoryCrm, type Records, steppingClock } from '../../testkit/memory-crm.js';

const start = Date.parse('2026-06-01T12:00:00Z');
const dayMs = 24 * 60 * 60 * 1000;

async function run(faults: Faults = {}, records: Records = new Map(), change = (crm: Crm) => crm) {
  const crm = change(await memoryCrm(faults, records));
  const lines: string[] = [];
  const clock = steppingClock(start);
  const report = await runLiveSuite({
    crm,
    seed: 7,
    clock,
    log: (line) => {
      lines.push(line);
    },
  });
  return { report, lines, records, clock, messages: report.problems.map(({ step, message }) => `${step}: ${message}`) };
}

const error = CrmError.parse({ code: 'internal', message: 'Broken on purpose.', retryable: false, reference: 'x-1' });
const notSupported = async () => ({ ok: false as const, error });

describe('runLiveSuite', () => {
  test('passes a correct CRM, logs the seed and leaves no record behind', async () => {
    const { report, lines, records } = await run();
    expect(report.problems).toEqual([]);
    expect(report).toMatchObject({ passed: true, seed: 7, tag: `gimble-live-7-${String(start)}` });
    expect(lines).toEqual([`Live suite: seed 7, run tag gimble-live-7-${String(start)}.`]);
    expect(records.size).toBe(0);
  });

  test('reports a field the CRM does not keep, with the seed in the log', async () => {
    const { report, lines } = await run({ drop: 'title' });
    expect(report.passed).toBe(false);
    expect(report.problems).toContainEqual(
      expect.objectContaining({
        objectType: 'contact',
        step: 'create',
        message: expect.stringMatching(/^title is missing\./),
      }),
    );
    expect(lines.at(-1)).toMatch(/^Seed 7: contact (create|update): title is missing\./);
  });

  test('reports a record search never finds, after trying for a minute when search settles late', async () => {
    const { messages, clock } = await run({ searchMisses: 1000, eventual: true });
    expect(messages).toContain('search: Search by name did not find r-1.');
    expect(messages).toContain('search: Search by email did not find r-2.');
    expect(clock.now()).toBeGreaterThanOrEqual(start + 120_000);
  });

  test('finds a record that search gives only on a later try', async () => {
    const { report } = await run({ searchMisses: 2, eventual: true });
    expect(report.problems).toEqual([]);
  });

  test('reports a search miss at once when search is immediate', async () => {
    const { messages, clock } = await run({ searchMisses: 1 });
    expect(messages).toEqual(['search: Search by name did not find r-1.']);
    expect(clock.now()).toBe(start);
  });
});

describe('runLiveSuite on a CRM that breaks the contract', () => {
  test('reports a delete that keeps the record, and a delete missing from listDeleted', async () => {
    expect((await run({ keepOnDelete: true })).messages).toEqual([
      'delete: get r-2 after delete gave the record.',
      'delete: get r-1 after delete gave the record.',
    ]);
    expect((await run({ noTombstones: true })).messages).toEqual([
      'list_deleted: r-2 is not listed.',
      'list_deleted: r-1 is not listed.',
    ]);
  });

  test('reports calls that fail', async () => {
    const { messages } = await run({ failing: ['get', 'delete', 'list'] });
    expect(messages).toEqual([
      'cleanup: list: internal: Broken on purpose.',
      'cleanup: list: internal: Broken on purpose.',
      'create: get: internal: Broken on purpose.',
      'update: get: internal: Broken on purpose.',
      'list: internal: Broken on purpose.',
      'create: get: internal: Broken on purpose.',
      'update: get: internal: Broken on purpose.',
      'list: internal: Broken on purpose.',
      'delete: delete r-2: internal: Broken on purpose.',
      'delete: delete r-1: internal: Broken on purpose.',
    ]);
  });

  test('reports a get that fails after a delete, and a list that misses the record', async () => {
    const missing = async () => ({ ok: true as const, value: { items: [] } });
    const { messages } = await run({ failing: ['get'], noRefObjects: true }, new Map(), (crm) => ({
      ...crm,
      contacts: { ...crm.contacts, list: missing },
    }));
    expect(messages).toContain('list: List did not give r-2.');
    expect(messages).toContain('delete: get r-1 after delete gave internal: Broken on purpose..');
  });

  test('skips the unsupported check when every operation is listed, and names any other error', async () => {
    const all = (crm: Crm): Crm => ({
      ...crm,
      capabilities: async () => {
        const caps = await crm.capabilities();
        if (!caps.ok) return caps;
        const { contact } = caps.value.objects;
        const every = ObjectType.options.map((type) => [type, { ...contact, operations: Operation.options }]);
        return { ok: true, value: { ...caps.value, objects: Object.fromEntries(every) } };
      },
    });
    const { report } = await run({}, new Map(), all);
    expect(report.problems.filter(({ step }) => step === 'unsupported')).toEqual([]);
    const missing = async (crm: Crm): Promise<Result<void>> => {
      const got = await crm.companies.get('none');
      return got.ok ? { ok: true, value: undefined } : got;
    };
    const failing = (crm: Crm): Crm => ({ ...crm, users: { ...crm.users, delete: async () => missing(crm) } });
    expect((await run({}, new Map(), failing)).messages).toEqual([
      'unsupported: delete is not listed, so it must return unsupported; not_found: No such record..',
    ]);
  });

  test('skips the steps an object does not list', async () => {
    const { report, records } = await run({ bareContacts: true });
    expect(report.problems).toEqual([]);
    expect(records.size).toBe(0);
  });

  test('passes a correct CRM with the hard profile on many seeds', async () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const crm = await memoryCrm();
      const clock = steppingClock(start);
      const report = await runLiveSuite({ crm, seed, profile: 'hard', clock, log: () => undefined });
      expect(report.problems).toEqual([]);
    }
  });

  test('reports a cursor that comes back twice', async () => {
    const { messages } = await run({ stuckCursor: true });
    const twice = 'list: A page gave the same next cursor as an earlier page.';
    expect(messages).toEqual([`cleanup: ${twice}`, `cleanup: ${twice}`, twice, twice]);
  });

  test('reports an unlisted operation that works, and a record it cannot delete', async () => {
    const { messages, records } = await run({ noCompanyDelete: true });
    expect(messages).toEqual(['cleanup: Delete is not listed, so r-1 stays in the CRM.']);
    expect([...records.keys()]).toEqual(['r-1']);
    const works = async (): Promise<Result<void>> => ({ ok: true, value: undefined });
    const working = (crm: Crm): Crm => ({ ...crm, users: { ...crm.users, delete: works } });
    expect((await run({}, new Map(), working)).messages).toEqual([
      'unsupported: delete is not listed, so it must return unsupported; it worked.',
    ]);
  });

  test('deletes only tagged records of runs older than a day', async () => {
    const old = `gimble-live-3-${String(start - dayMs - 1)}`;
    const fresh = `gimble-live-3-${String(start - 1000)}`;
    const company = (name: string): JsonObject => ({
      name,
      emails: [],
      phones: [],
      addresses: [],
      customFields: {},
      status: 'active',
    });
    const records: Records = new Map([
      ['old-1', { ...company(`${old} Acme`), id: 'old-1' }],
      ['new-1', { ...company(`${fresh} Acme`), id: 'new-1' }],
      ['own-1', { ...company('Acme'), id: 'own-1' }],
    ]);
    const { report } = await run({}, records);
    expect(report.problems).toEqual([]);
    expect([...records.keys()]).toEqual(['new-1', 'own-1']);
  });

  test('reports what it cannot read, and goes on with the other objects', async () => {
    const broken = (crm: Crm): Crm => ({
      ...crm,
      users: { ...crm.users, list: notSupported },
      contacts: { ...crm.contacts, create: notSupported },
      fields: { ...crm.fields, list: async (type) => (type === 'company' ? notSupported() : crm.fields.list(type)) },
    });
    const { messages, records } = await run({}, new Map(), broken);
    expect(messages).toEqual([
      'start: list: internal: Broken on purpose.',
      'create: The field definitions could not be read: Broken on purpose.',
      'create: internal: Broken on purpose.',
    ]);
    expect(records.size).toBe(0);
  });

  test('reports a create without a record and a failed update', async () => {
    const broken = (crm: Crm): Crm => ({
      ...crm,
      // @ts-expect-error a CRM that breaks the contract
      companies: { ...crm.companies, create: async () => ({ ok: true, value: null }) },
      contacts: { ...crm.contacts, update: notSupported },
    });
    const { messages } = await run({}, new Map(), broken);
    expect(messages).toEqual(['create: Create did not return a record.', 'update: internal: Broken on purpose.']);
  });

  test('reports an update that returns only a part of the record', async () => {
    const partial = (crm: Crm): Crm => ({
      ...crm,
      contacts: {
        ...crm.contacts,
        update: async (...input) => {
          const got = await crm.contacts.update(...input);
          return got.ok ? { ok: true, value: { ...got.value, emails: [] } } : got;
        },
      },
    });
    const { messages } = await run({}, new Map(), partial);
    expect(messages).toEqual([expect.stringMatching(/^update: The record it returned: emails is \[\]/)]);
  });

  test('deletes what it created when a call throws', async () => {
    const throwing = (crm: Crm): Crm => ({
      ...crm,
      contacts: { ...crm.contacts, search: () => Promise.reject(new Error('Thrown on purpose.')) },
    });
    const records: Records = new Map();
    await expect(run({}, records, throwing)).rejects.toThrow('Thrown on purpose.');
    expect(records.size).toBe(0);
  });

  test('reports capabilities it cannot read', async () => {
    const { messages } = await run({}, new Map(), (crm) => ({ ...crm, capabilities: notSupported }));
    expect(messages).toEqual(['start: capabilities: Broken on purpose.']);
  });

  test('uses the system clock and console.log when none is passed', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const report = await runLiveSuite({ crm: await memoryCrm(), seed: 1 });
    expect(report.passed).toBe(true);
    expect(log).toHaveBeenCalledWith(`Live suite: seed 1, run tag ${report.tag}.`);
    log.mockRestore();
  });
});

test('checked names input that does not fit', () => {
  expect(checked('pageSize is too large.')).toEqual({
    ok: false,
    message: 'The suite made input that does not fit: pageSize is too large.',
  });
});
