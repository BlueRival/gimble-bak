import { RemoteId } from '@gimble/server';
import { describe, expect, test } from 'vitest';
import {
  afterUpdate,
  closedDeal,
  comparable,
  differences,
  emptyOf,
  stillHeld,
} from '../../../src/testkit/live-compare.js';

describe('differences', () => {
  test('passes equal values and ignores what only the record has', () => {
    const expected = { name: 'A', emails: [{ address: 'a@example.com', primary: true }] };
    const actual = { ...expected, id: 'c-1', emails: [{ address: 'a@example.com', primary: true, kind: 'work' }] };
    expect(differences(expected, actual)).toEqual([]);
  });

  test('takes the kind "other" for a kind the CRM cannot keep, and no other kind', () => {
    const written = { emails: [{ address: 'a@example.com', kind: 'work' }], due: { kind: 'date' } };
    expect(differences(written, { ...written, emails: [{ address: 'a@example.com', kind: 'other' }] })).toEqual([]);
    const wrong = { emails: [{ address: 'a@example.com', kind: 'personal' }], due: { kind: 'other' } };
    expect(differences(written, wrong)).toEqual([
      'due.kind is "other", expected "date".',
      'emails[0].kind is "personal", expected "work".',
    ]);
  });

  test('compares decimals by value and instants by time', () => {
    const expected = { amount: '12.50', at: '2026-01-01T10:00:00Z', count: '7', neg: '-0.0' };
    const actual = { amount: '12.5', at: '2026-01-01T10:00:00.000Z', count: 7, neg: '0' };
    expect(differences(expected, actual)).toEqual([]);
  });

  test('compares text and dates exactly', () => {
    const problems = differences({ name: 'A', day: '2026-01-01' }, { name: 'a', day: '2026-01-02' });
    expect(problems).toEqual(['day is "2026-01-02", expected "2026-01-01".', 'name is "a", expected "A".']);
  });

  test('names a list of another length and an object that is not one', () => {
    const expected = { phones: [{ number: '1' }], address: { city: 'A' } };
    expect(differences(expected, { phones: [], address: 'A' })).toEqual([
      'address is "A", expected {"city":"A"}.',
      'phones is [], expected [{"number":"1"}].',
    ]);
  });

  test('names a missing field and a value of the wrong kind by its path', () => {
    const expected = { customFields: { f: { type: 'text', value: 'x' } }, phones: [{ number: '1' }], name: 'A' };
    const actual = { customFields: {}, phones: 'none', name: { first: 'A' } };
    expect(differences(expected, actual)).toEqual([
      'customFields.f is missing.',
      'name is {"first":"A"}, expected "A".',
      'phones is "none", expected [{"number":"1"}].',
    ]);
  });

  test('compares lists of plain values in any order, and lists of objects in order', () => {
    expect(differences({ tags: ['b', 'a'] }, { tags: ['a', 'b'] })).toEqual([]);
    expect(differences({ tags: ['a'] }, { tags: ['a', 'b'] })).toEqual(['tags is ["a","b"], expected ["a"].']);
    const people = [{ name: 'A' }, { name: 'B' }];
    expect(differences({ people }, { people: people.toReversed() })).toEqual([
      'people[0].name is "B", expected "A".',
      'people[1].name is "A", expected "B".',
    ]);
  });
});

describe('comparable', () => {
  test('compares a custom reference by id, since a record may leave its object type out', () => {
    const reference = { type: 'reference', value: { objectType: 'company', id: 'c-1' } };
    const input = { name: 'A', customFields: { r: reference } };
    expect(comparable(input)).toEqual({ name: 'A', customFields: { r: { type: 'reference', value: { id: 'c-1' } } } });
    expect(comparable({ name: 'A' })).toEqual({ name: 'A' });
    const other = { customFields: { t: { type: 'text', value: 'x' }, r: { type: 'reference', value: {} } } };
    const withoutId = { type: 'reference', value: { id: null } };
    expect(comparable(other)).toEqual({ customFields: { t: other.customFields.t, r: withoutId } });
  });
});

describe('links', () => {
  const [contact, deal] = [
    { objectType: 'contact', id: '1' },
    { objectType: 'deal', id: '1' },
  ] as const;

  test('may come back in another order, and with ones the CRM added', () => {
    const company = { objectType: 'company', id: '9' };
    expect(differences({ links: [contact, deal] }, { links: [company, deal, contact] })).toEqual([]);
  });

  test('must hold every one that was written', () => {
    expect(differences({ links: [contact, deal] }, { links: [contact] })).toHaveLength(1);
    expect(differences({ links: [deal] }, { links: [contact, 'x'] })).toHaveLength(1);
    expect(differences({ links: [deal] }, { name: 'A' })).toEqual(['links is missing.']);
  });
});

describe('closedDeal', () => {
  const stage = { name: 'A', order: 0, status: 'active' } as const;
  const stages = [
    { ...stage, id: RemoteId.parse('o'), outcome: 'open' as const },
    { ...stage, id: RemoteId.parse('w'), outcome: 'won' as const },
  ];
  const refs = { users: [], records: [], pipelines: [{ id: RemoteId.parse('p'), stages }] };

  test('gives back its outcome, and not the stage or the close date it was given', () => {
    const won = { name: 'A', stageId: 'w', closeDate: '2027-01-01' };
    expect(closedDeal(won, refs)).toEqual({ name: 'A', outcome: 'won' });
  });

  test('has a close date even when the update cleared it, unlike an open deal', () => {
    expect(emptyOf({ outcome: 'won' }, ['closeDate', 'amount'])).toEqual(['amount']);
    expect(emptyOf({ stageId: 'o' }, ['closeDate'])).toEqual(['closeDate']);
  });

  test('changes nothing of an open deal or another record', () => {
    for (const written of [{ stageId: 'o', closeDate: '2027-01-01' }, { name: 'A' }]) {
      expect(closedDeal(written, refs)).toBe(written);
    }
  });
});

describe('afterUpdate', () => {
  test('expects nothing of done after a write of the task status, which decides it', () => {
    const { expected } = afterUpdate({ subject: 'A', done: false }, { changes: { taskStatus: 'closed' }, clear: [] });
    expect(expected).toEqual({ subject: 'A', taskStatus: 'closed' });
    const both = afterUpdate({ subject: 'A', done: false }, { changes: { done: true }, clear: [] });
    expect(both.expected).toEqual({ subject: 'A', done: true });
  });

  test('expects no lost reason after a change of stage without one', () => {
    const lost = { stageId: '1', lostReason: 'Price' };
    expect(afterUpdate(lost, { changes: { stageId: '2' }, clear: [] }).expected).toEqual({ stageId: '2' });
    const again = { stageId: '1', lostReason: 'Other' };
    expect(afterUpdate(lost, { changes: again, clear: [] }).expected).toEqual(again);
  });

  test('applies the changes and leaves out what the update empties', () => {
    const custom = { f: { type: 'text', value: 'x' }, g: { type: 'boolean', value: true } };
    const created = { name: 'A', website: 'w', customFields: custom };
    const changes = { name: 'B', customFields: { f: { type: 'clear' }, h: { type: 'text', value: 'y' } } };
    expect(afterUpdate(created, { changes, clear: ['website'] })).toEqual({
      expected: { name: 'B', customFields: { g: { type: 'boolean', value: true }, h: { type: 'text', value: 'y' } } },
      cleared: ['website', 'customFields.f'],
    });
  });

  test('keeps a record without custom fields without them', () => {
    expect(afterUpdate({ name: 'A' }, { changes: { name: 'B' }, clear: [] })).toEqual({
      expected: { name: 'B' },
      cleared: [],
    });
  });
});

describe('stillHeld', () => {
  test('passes emptied fields and names each one that still holds a value', () => {
    const customFields = { f: { type: 'text', value: 'x' } };
    const record = { website: null, phones: [], description: '', name: 'A', customFields };
    const cleared = ['website', 'phones', 'description', 'parentCompanyId', 'name', 'customFields.f', 'customFields.g'];
    expect(stillHeld(record, cleared)).toEqual([
      'name should be empty and is "A".',
      'customFields.f should be empty and is {"type":"text","value":"x"}.',
    ]);
    expect(stillHeld(null, ['name'])).toEqual([]);
  });
});
