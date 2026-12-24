import { describe, expect, test } from 'vitest';
import { CallUpdate, MeetingCreate, NoteCreate, NoteUpdate, TaskCreate } from '../../../src/model/activities.js';
import { Deal, DealCreate, DealUpdate } from '../../../src/model/deals.js';
import {
  CompanyCreate,
  CompanyUpdate,
  Contact,
  ContactCreate,
  ContactUpdate,
  LeadConvert,
  LeadCreate,
} from '../../../src/model/people.js';

const workEmail = { address: 'pat@example.com', kind: 'work', primary: true };
const workPhone = { number: '555 0100', kind: 'work', primary: true };
const company = { objectType: 'company', id: 'c-1' };

function messages(result: { readonly error?: { readonly issues: readonly { readonly message: string }[] } }) {
  return result.error?.issues.map((issue) => issue.message);
}

describe('names of people', () => {
  test.each([ContactCreate, LeadCreate])('a new person needs a first or last name that is not blank', (schema) => {
    const message = 'Give firstName, lastName or both.';

    expect(schema.safeParse({ firstName: 'Pat' }).success).toBe(true);
    expect(schema.safeParse({ lastName: 'Lee' }).success).toBe(true);
    expect(messages(schema.safeParse({ title: 'Buyer' }))).toEqual([message]);
    expect(messages(schema.safeParse({ firstName: ' ', lastName: '' }))).toEqual([message]);
  });

  test('a change to a person needs no name', () => {
    expect(ContactUpdate.parse({ title: 'Buyer' })).toEqual({ title: 'Buyer' });
  });
});

describe('primary entries', () => {
  test.each([{ emails: [workEmail, workEmail] }, { phones: [workPhone, workPhone] }])(
    'a list has at most one',
    (change) => {
      expect(messages(ContactUpdate.safeParse(change))).toEqual(['Mark at most one entry as primary.']);
    },
  );

  test('a list may have one, or none', () => {
    const other = { ...workEmail, primary: false };

    expect(CompanyUpdate.safeParse({ emails: [workEmail, other] }).success).toBe(true);
    expect(CompanyUpdate.safeParse({ emails: [other, other] }).success).toBe(true);
  });
});

describe('read shapes', () => {
  const contact = {
    id: '1',
    name: 'Pat Lee',
    emails: [workEmail],
    phones: [],
    addresses: [],
    status: 'active',
    customFields: { tier: { type: 'enum', value: 'gold' } },
  };

  test('a record is the same after a round trip through JSON', () => {
    const parsed = Contact.parse(contact);

    expect(JSON.parse(JSON.stringify(parsed))).toEqual(contact);
  });

  test('a record cannot be changed', () => {
    expect(Object.isFrozen(Contact.parse(contact))).toBe(true);
  });

  test('null is refused in place of an absent field', () => {
    expect(Contact.safeParse({ ...contact, title: null }).success).toBe(false);
  });

  test('a deal always has a pipeline, a stage and an outcome', () => {
    const result = Deal.safeParse({ id: '1', name: 'Big', contactIds: [], status: 'active', customFields: {} });

    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(['pipelineId', 'stageId', 'outcome']);
  });
});

describe('write shapes', () => {
  test.each([
    ['id', '1'],
    ['version', 'v1'],
    ['createdAt', '2026-12-13T07:10:00Z'],
    ['outcome', 'won'],
  ])('a write refuses %s, which the CRM sets', (key, value) => {
    expect(DealCreate.safeParse({ name: 'Big', [key]: value }).error?.issues).toMatchObject([{ keys: [key] }]);
  });

  test('a create needs what the read shape requires, and an update does not', () => {
    expect(CompanyCreate.safeParse({}).success).toBe(false);
    expect(DealUpdate.parse({})).toEqual({});
    expect(CallUpdate.parse({ outcome: 'answered' })).toEqual({ outcome: 'answered' });
  });

  test('an activity is linked to at least one record', () => {
    const message = 'Link this to at least one record.';

    expect(NoteCreate.safeParse({ body: 'Hi', links: [company] }).success).toBe(true);
    expect(messages(NoteCreate.safeParse({ body: 'Hi', links: [] }))).toEqual([message]);
    expect(messages(NoteUpdate.safeParse({ links: [] }))).toEqual([message]);
    expect(NoteCreate.safeParse({ body: 'Hi' }).success).toBe(false);
  });

  test('a task is due on a date or at a moment', () => {
    const task = { done: false, links: [company] };

    expect(TaskCreate.safeParse({ ...task, due: { kind: 'date', date: '2026-12-13' } }).success).toBe(true);
    expect(TaskCreate.safeParse({ ...task, due: { kind: 'date', at: '2026-12-13T07:10:00Z' } }).success).toBe(false);
  });

  test('a meeting needs its start, end and attendees', () => {
    const result = MeetingCreate.safeParse({ allDay: false, links: [company] });

    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(['startAt', 'endAt', 'attendees']);
  });

  test('a lead can be converted without a company, but not without a contact', () => {
    const none = { mode: 'none' };

    expect(LeadConvert.safeParse({ contact: { mode: 'create' }, company: none }).success).toBe(true);
    expect(LeadConvert.safeParse({ contact: none, company: none }).success).toBe(false);
  });
});
