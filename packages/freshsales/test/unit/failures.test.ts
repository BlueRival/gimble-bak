import { CompanyCreate, ContactUpdate, DealUpdate, MeetingUpdate, NoteCreate, NoteUpdate } from '@gimble/server';
import { type CallContext, type FieldCache, fail, type Outcome } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { companies } from '../../src/company.js';
import { contacts } from '../../src/contact.js';
import { deals } from '../../src/deal.js';
import { fields } from '../../src/fields.js';
import { meetings } from '../../src/meeting.js';
import { notes } from '../../src/note.js';
import { pipelines } from '../../src/pipeline.js';
import { tasks } from '../../src/task.js';
import { users } from '../../src/user.js';
import { account, cacheOf, codeOf, id, run } from './helpers.js';

const views = { filters: [{ id: 4, name: 'All Accounts' }] };
const deal = { id: 9, contact_ids: [], sales_account_id: 1, deal_pipeline_id: 1, deal_stage_id: 1, custom_field: {} };
const listed = { deal_pipelines: [{ id: 1 }] };
const stages = { deal_stages: [{ id: 11, name: '', deal_pipeline_id: 2 }] };
type Call = (ctx: CallContext) => Promise<Outcome<object>>;

/** Each call with the answers before the one that cannot be read. */
const calls: readonly (readonly [string, readonly object[], Call])[] = [
  ['the views of a list', [], (ctx) => companies.list(ctx, {})],
  ['a page of a list', [views], (ctx) => companies.list(ctx, {})],
  ['a listed record on its own', [views, { sales_accounts: [{ id: 1 }] }], (ctx) => companies.list(ctx, {})],
  ['a page of tasks', [], (ctx) => tasks.list(ctx, {})],
  ['a record', [], (ctx) => companies.get(ctx, id(1), {})],
  ['a new record', [], (ctx) => companies.create(ctx, CompanyCreate.parse({ name: 'Example Co' }))],
  [
    'the record a change starts from',
    [],
    (ctx) => contacts.update(ctx, id(1), change(ContactUpdate, { companyId: '2' })),
  ],
  ['a changed record', [{ deal }], (ctx) => deals.update(ctx, id(9), change(DealUpdate, { contactIds: [] }))],
  ['a search', [], (ctx) => deals.search(ctx, { field: 'name', value: 'x' })],
  ['a note', [], (ctx) => notes.update(ctx, id(3), change(NoteUpdate, { body: 'x' }))],
  ['the users', [], (ctx) => users.list(ctx)],
  ['the pipelines', [], (ctx) => pipelines.list(ctx)],
  ['the stages of the default pipeline', [listed], (ctx) => pipelines.list(ctx)],
  ['the stages of a pipeline', [listed, stages], (ctx) => pipelines.get(ctx, id(1))],
  ['the fields', [], (ctx) => fields.list(ctx, 'contact')],
  ['the currencies of a deal', [{ fields: [] }], (ctx) => fields.list(ctx, 'deal')],
  ['the pipelines of a deal', [{ fields: [] }, { currencies: [] }], (ctx) => fields.list(ctx, 'deal')],
  ['the currencies', [], (ctx) => fields.settings(ctx)],
];

function change<T>(schema: { parse: (value: object) => T }, value: object) {
  return { changes: schema.parse(value), options: {} };
}

describe('an answer that cannot be read', () => {
  it.each(calls)('fails the call: %s', async (_name, before, call) => {
    const { ctx, sent } = run([...before, null], cacheOf());
    expect(codeOf(await call(ctx))).toBe('response_invalid');
    expect(sent).toHaveLength(before.length + 1);
  });

  it('is an appointment without its times, and a deal without a stage', async () => {
    const without = { id: 5, targetable: null, appointment_attendee_ids: [] };
    const { ctx } = run([{ appointment: without }, { deal: { ...deal, deal_stage_id: null } }]);
    expect(codeOf(await meetings.get(ctx, id(5), {}))).toBe('response_invalid');
    expect(codeOf(await deals.get(ctx, id(9), {}))).toBe('response_invalid');
  });
});

describe('the fields or settings of the account', () => {
  const refused = fail('permission_denied', 'No.');
  const without = (part: Partial<FieldCache>): FieldCache => ({ ...cacheOf(), ...part });

  it.each([
    ['definitions', without({ definitions: async () => refused })],
    ['settings', without({ settings: async () => refused })],
  ])('fail every call on a record when the %s cannot be read, before anything is sent', async (_name, cache) => {
    const { ctx, sent } = run([], cache);
    const got = [
      await companies.get(ctx, id(1), {}),
      await companies.create(ctx, CompanyCreate.parse({ name: 'Example Co' })),
      await contacts.update(ctx, id(1), change(ContactUpdate, { title: 'x' })),
    ];
    expect(got.map(codeOf)).toEqual(got.map(() => 'permission_denied'));
    expect(sent).toEqual([]);
  });
});

describe('input this CRM has no place for', () => {
  it('is refused before anything is sent', async () => {
    const { ctx, sent } = run([], cacheOf());
    const two = [1, 2].map(() => ({ kind: 'other', city: 'Springfield' }));
    const got = [
      await companies.create(ctx, CompanyCreate.parse({ name: 'x', addresses: two })),
      await companies.create(ctx, CompanyCreate.parse({ name: 'x', addresses: [{ kind: 'billing', city: 'x' }] })),
      await notes.create(ctx, NoteCreate.parse({ body: 'x', links: [{ objectType: 'lead', id: '1' }] })),
      await notes.create(ctx, NoteCreate.parse({ body: 'x', links: [{ objectType: 'contact', id: 'x' }] })),
      await tasks.list(ctx, { cursor: 'overdue:1' }),
    ];
    expect(got.map(codeOf)).toEqual(got.map(() => 'validation_failed'));
    expect(sent).toEqual([]);
  });

  it('is an all-day meeting that starts within a day or has no length', async () => {
    const current = { id: 5, from_date: '2026-02-03T08:00:00Z', end_date: '2026-02-04T00:00:00Z', targetable: null };
    const appointment = { ...current, appointment_attendee_ids: [] };
    const { ctx } = run([{ appointment }, { appointment }]);
    const within = await meetings.update(ctx, id(5), change(MeetingUpdate, { allDay: true }));
    const endAt = '2026-02-04T00:00:00.000Z';
    const none = await meetings.update(ctx, id(5), change(MeetingUpdate, { allDay: true, startAt: endAt, endAt }));
    expect([within, none].map((got) => got.ok || got.error.issues?.[0]?.path)).toEqual(['startAt', 'endAt']);
  });

  it('is no field list for an object without fields, and an error for one it does not have', async () => {
    const { ctx } = run([]);
    expect(await fields.list(ctx, 'task')).toEqual({ ok: true, value: { items: [] } });
    expect(codeOf(await fields.list(ctx, 'lead'))).toBe('unsupported');
  });
});

describe('an update that changes nothing in the CRM', () => {
  it('only reads the record', async () => {
    const { ctx, sent } = run([{ deal }, { deal }], cacheOf());
    await deals.update(ctx, id(9), change(DealUpdate, { contactIds: [] }));
    expect(sent.map(({ method }) => method)).toEqual(['GET', 'GET']);
  });

  it('deletes a record by its id', async () => {
    const { ctx, sent } = run([{ sales_account: account(1) }]);
    expect(await companies.delete(ctx, id(1))).toEqual({ ok: true, value: undefined });
    expect(sent[0]?.method).toBe('DELETE');
  });
});
