import { describe, expect, it } from 'vitest';
import { FieldDefinition, Instant, LeadCreate, LeadUpdate, RemoteId } from '@gimble/server';
import { type FieldCache, type HttpClient, TenantSettings } from '@gimble/server/connector';
import { leads } from '../../src/lead.js';
import { callContext, fakeHttp } from './http.js';

const leadId = 'adf21080-0e10-11eb-879b-05d71fb426ec';
const otherId = 'b1c2d3e4-0e10-11eb-879b-05d71fb426ec';
const v1 = 'https://api.pipedrive.com/api/v1';
const v2 = 'https://api.pipedrive.com/api/v2';

const lead = (more: object = {}) => ({
  id: leadId,
  title: 'Ada Lovelace',
  owner_id: 77,
  creator_id: 77,
  label_ids: [],
  person_id: 601,
  organization_id: 512,
  source_name: 'API',
  origin: 'API',
  deal_id: null,
  is_archived: false,
  was_seen: false,
  value: null,
  expected_close_date: null,
  add_time: '2026-01-02T03:04:05.000Z',
  update_time: '2026-02-03T04:05:06.000Z',
  visible_to: '3',
  ...more,
});
const person = (id: number, more: object = {}) => ({
  id,
  name: 'Ada Lovelace',
  first_name: 'Ada',
  last_name: 'Lovelace',
  owner_id: 77,
  org_id: 512,
  emails: [{ value: 'ada@example.com', primary: true, label: 'work' }],
  phones: [{ value: '+1 555 0100', primary: true, label: 'home' }],
  ...more,
});
const org = (id: number, name = 'Example Co') => ({ id, name, owner_id: 77 });
const one = (data: object) => ({ success: true, data });
const many = (data: object[]) => ({ success: true, data, additional_data: { next_cursor: null } });
const page = (data: object[], pagination: object = {}) => ({
  success: true,
  data,
  additional_data: { pagination: { start: 0, limit: 100, more_items_in_collection: false, ...pagination } },
});
const run = (bodies: readonly object[], fields?: FieldCache) => {
  const { http, sent } = fakeHttp(bodies);
  return { ctx: callContext(http, fields), sent };
};
const id = (value: string) => RemoteId.parse(value);

const read = {
  id: leadId,
  createdAt: '2026-01-02T03:04:05.000Z',
  updatedAt: '2026-02-03T04:05:06.000Z',
  customFields: {},
  name: 'Ada Lovelace',
  firstName: 'Ada',
  lastName: 'Lovelace',
  ownerId: '77',
  companyName: 'Example Co',
  emails: [{ address: 'ada@example.com', kind: 'work', primary: true }],
  phones: [{ number: '+1 555 0100', kind: 'home', primary: true }],
  addresses: [],
  converted: false,
  status: 'active',
};

const sizeKey = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const budgetKey = 'f1e2d3c4b5a60718293a4b5c6d7e8f9012345678';
const definition = (key: string, type: 'text' | 'money') =>
  FieldDefinition.parse({ objectType: 'lead', key, label: key, type, custom: true, required: false, readOnly: false });
const leadFields: FieldCache = {
  definitions: async () => ({ ok: true, value: [definition(sizeKey, 'text'), definition(budgetKey, 'money')] }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({}) }),
};

describe('leads: reading', () => {
  it('reads a lead with the names and contact points of its person and the name of its organization', async () => {
    const { ctx, sent } = run([one(lead()), many([person(601)]), many([org(512)])]);
    expect(await leads.get?.(ctx, id(leadId), {})).toEqual({ ok: true, value: read });
    expect(sent.map(({ method, url, query }) => ({ method, url, query }))).toEqual([
      { method: 'GET', url: `${v1}/leads/${leadId}`, query: undefined },
      { method: 'GET', url: `${v2}/persons`, query: { ids: '601' } },
      { method: 'GET', url: `${v2}/organizations`, query: { ids: '512' } },
    ]);
  });

  it('reads a converted lead with the deal it became and the person and organization the deal kept', async () => {
    const { ctx } = run([one(lead({ deal_id: 701, is_archived: true })), many([person(601)]), many([org(512)])]);
    const got = await leads.get?.(ctx, id(leadId), {});
    expect(got?.ok && got.value).toMatchObject({
      converted: true,
      convertedDealId: '701',
      convertedContactId: '601',
      convertedCompanyId: '512',
      status: 'archived',
    });
  });

  it('reads a lead with neither person nor organization from its title alone, with no more calls', async () => {
    const { ctx, sent } = run([one(lead({ person_id: null, organization_id: null, owner_id: null }))]);
    const got = await leads.get?.(ctx, id(leadId), {});
    expect(got).toEqual({
      ok: true,
      value: {
        ...read,
        firstName: undefined,
        lastName: undefined,
        ownerId: undefined,
        companyName: undefined,
        emails: [],
        phones: [],
      },
    });
    expect(sent).toHaveLength(1);
  });

  it('reads custom fields from the deal fields at the top of the lead, a money value with its currency', async () => {
    const custom = { [sizeKey]: 'Large', [budgetKey]: 1200, [`${budgetKey}_currency`]: 'EUR' };
    const { ctx } = run([one(lead({ person_id: null, organization_id: null, ...custom }))], leadFields);
    const got = await leads.get?.(ctx, id(leadId), {});
    expect(got?.ok && got.value.customFields).toEqual({
      [sizeKey]: { type: 'text', value: 'Large' },
      [budgetKey]: { type: 'money', value: { amount: '1200', currency: 'EUR' } },
    });
  });

  it('answers not_found for an id that is not a lead id, without a call', async () => {
    const { ctx, sent } = run([]);
    expect(await leads.get?.(ctx, id('901'), {})).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(sent).toHaveLength(0);
  });

  it('lists converted leads too, and reads the persons and organizations of a page in one call each', async () => {
    const second = lead({ id: otherId, person_id: 602, organization_id: 512 });
    const { ctx, sent } = run([
      page([lead(), second], { more_items_in_collection: true, next_start: 2 }),
      many([person(601), person(602, { first_name: 'Grace', last_name: 'Hopper', name: 'Grace Hopper' })]),
      many([org(512)]),
    ]);
    const got = await leads.list?.(ctx, { pageSize: 500 });
    expect(sent[0]).toMatchObject({ method: 'GET', url: `${v1}/leads` });
    expect(sent[0]?.query).toEqual({ start: '0', limit: '100', sort: 'id ASC', converted: 'true' });
    expect(sent[1]?.query).toEqual({ ids: '601,602' });
    expect(sent[2]?.query).toEqual({ ids: '512' });
    expect(got).toMatchObject({
      ok: true,
      value: { items: [{ firstName: 'Ada' }, { firstName: 'Grace' }], nextCursor: '2' },
    });
  });

  it('lists changes oldest first from the start of the second, and drops those changed before it', async () => {
    const early = lead({ person_id: null, organization_id: null, update_time: '2026-02-03T04:05:06.000Z' });
    const late = lead({ id: otherId, person_id: null, organization_id: null, update_time: '2026-02-03T04:05:07Z' });
    const { ctx, sent } = run([page([early, late])]);
    const got = await leads.list?.(ctx, { modifiedSince: Instant.parse('2026-02-03T04:05:06.500Z'), cursor: '4' });
    expect(sent[0]?.query).toEqual({
      start: '4',
      limit: '100',
      sort: 'update_time ASC',
      updated_since: '2026-02-03T04:05:06Z',
      converted: 'true',
    });
    expect(got?.ok && got.value.items.map(({ id: found }) => found)).toEqual([otherId]);
    expect(got?.ok && got.value.nextCursor).toBeUndefined();
  });

  it('lists the archived leads after the others when asked, through a cursor of their own', async () => {
    const bare = lead({ person_id: null, organization_id: null });
    const { ctx, sent } = run([page([bare]), page([bare], { more_items_in_collection: true, next_start: 1 })]);
    const first = await leads.list?.(ctx, { includeArchived: true });
    expect(first?.ok && first.value.nextCursor).toBe('archived:');
    const second = await leads.list?.(ctx, { includeArchived: true, cursor: 'archived:' });
    expect(sent[1]).toMatchObject({ url: `${v1}/leads/archived` });
    expect(sent[1]?.query).toMatchObject({ start: '0' });
    expect(second?.ok && second.value.nextCursor).toBe('archived:1');
  });

  it('refuses a cursor that did not come from a lead list', async () => {
    const { ctx, sent } = run([]);
    const got = await leads.list?.(ctx, { cursor: 'abc' });
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
    expect(sent).toHaveLength(0);
  });

  it('passes on a failure to read the persons of a page', async () => {
    const down = { ok: false, error: { code: 'unavailable', message: 'down', retryable: true } } as const;
    const { http } = fakeHttp([page([lead()])]);
    let calls = 0;
    const failing: HttpClient = { ...http, json: async (...args) => (++calls === 1 ? http.json(...args) : down) };
    expect(await leads.list?.(callContext(failing), {})).toEqual(down);
  });
});

describe('leads: writing', () => {
  const created = { title: 'Ada Lovelace', person_id: 601, organization_id: 512 };

  it('creates the organization, then the person in it, then the lead linked to both', async () => {
    const { ctx, sent } = run([one(org(512)), one(person(601)), one(lead({ [sizeKey]: 'Large' }))], leadFields);
    const got = await leads.create?.(
      ctx,
      LeadCreate.parse({
        firstName: 'Ada',
        lastName: 'Lovelace',
        ownerId: id('77'),
        companyName: 'Example Co',
        emails: [{ address: 'ada@example.com', kind: 'work', primary: true }],
        customFields: {
          [sizeKey]: { type: 'text', value: 'Large' },
          [budgetKey]: { type: 'money', value: { amount: '1200', currency: 'EUR' } },
        },
      }),
    );
    expect(sent.map(({ method, url, retrySafe }) => ({ method, url, retrySafe }))).toEqual([
      { method: 'POST', url: `${v2}/organizations`, retrySafe: false },
      { method: 'POST', url: `${v2}/persons`, retrySafe: false },
      { method: 'POST', url: `${v1}/leads`, retrySafe: false },
    ]);
    expect(sent[0]?.body).toEqual({ kind: 'json', value: { name: 'Example Co', owner_id: 77 } });
    expect(sent[1]?.body).toEqual({
      kind: 'json',
      value: {
        first_name: 'Ada',
        last_name: 'Lovelace',
        emails: [{ value: 'ada@example.com', primary: true, label: 'work' }],
        owner_id: 77,
        org_id: 512,
      },
    });
    expect(sent[2]?.body).toEqual({
      kind: 'json',
      value: {
        ...created,
        owner_id: 77,
        [sizeKey]: 'Large',
        [budgetKey]: 1200,
        [`${budgetKey}_currency`]: 'EUR',
      },
    });
    expect(got?.ok && got.value).toMatchObject({
      ...read,
      customFields: { [sizeKey]: { type: 'text', value: 'Large' } },
    });
  });

  it('creates only the person and the lead when no company name is given, titled with the name given', async () => {
    const { ctx, sent } = run([
      one(person(601, { first_name: '', name: 'Lovelace' })),
      one(lead({ organization_id: null })),
    ]);
    await leads.create?.(ctx, { lastName: 'Lovelace' });
    expect(sent.map(({ url }) => url)).toEqual([`${v2}/persons`, `${v1}/leads`]);
    expect(sent[0]?.body).toEqual({ kind: 'json', value: { first_name: '', last_name: 'Lovelace' } });
    expect(sent[1]?.body).toEqual({ kind: 'json', value: { title: 'Lovelace', person_id: 601 } });
  });

  it('names the records it made when a later call of a create fails', async () => {
    const down = { ok: false, error: { code: 'unavailable', message: 'down', retryable: true } } as const;
    const answers = [one(org(512)), one(person(601))];
    const { http } = fakeHttp(answers);
    let calls = 0;
    const failAt = (at: number): HttpClient => ({
      ...http,
      json: async (...args) => (++calls === at ? down : http.json(...args)),
    });
    const changes = { firstName: 'Ada', companyName: 'Example Co' };
    const atPerson = await leads.create?.(callContext(failAt(2)), changes);
    expect(atPerson).toMatchObject({
      ok: false,
      error: { code: 'unavailable', partial: [{ objectType: 'company', id: '512' }] },
    });
    calls = 0;
    const second = fakeHttp(answers);
    const atLead: HttpClient = {
      ...second.http,
      json: async (...args) => (++calls === 3 ? down : second.http.json(...args)),
    };
    expect(await leads.create?.(callContext(atLead), changes)).toMatchObject({
      ok: false,
      error: {
        partial: [
          { objectType: 'company', id: '512' },
          { objectType: 'contact', id: '601' },
        ],
      },
    });
  });

  it('updates the organization, the person and the lead each with its own part, then reads the links', async () => {
    const { ctx, sent } = run([
      one(lead()),
      one(org(512)),
      one(person(601)),
      one(lead()),
      many([person(601)]),
      many([org(512, 'Example Group')]),
    ]);
    const got = await leads.update?.(ctx, id(leadId), {
      changes: LeadUpdate.parse({ firstName: 'Augusta', companyName: 'Example Group', ownerId: '78' }),
      options: {},
    });
    expect(sent.map(({ method, url }) => `${method} ${url}`)).toEqual([
      `GET ${v1}/leads/${leadId}`,
      `PATCH ${v2}/organizations/512`,
      `PATCH ${v2}/persons/601`,
      `PATCH ${v1}/leads/${leadId}`,
      `GET ${v2}/persons`,
      `GET ${v2}/organizations`,
    ]);
    expect(sent[1]?.body).toEqual({ kind: 'json', value: { name: 'Example Group' } });
    expect(sent[2]?.body).toEqual({ kind: 'json', value: { first_name: 'Augusta' } });
    expect(sent[3]?.body).toEqual({ kind: 'json', value: { owner_id: 78 } });
    expect(got?.ok && got.value.companyName).toBe('Example Group');
  });

  it('unlinks the organization to clear the company name, and touches neither person nor organization', async () => {
    const { ctx, sent } = run([one(lead()), one(lead({ organization_id: null })), many([person(601)])]);
    await leads.update?.(ctx, id(leadId), { changes: {}, options: { clear: ['companyName'] } });
    expect(sent.map(({ method, url }) => `${method} ${url}`).slice(0, 2)).toEqual([
      `GET ${v1}/leads/${leadId}`,
      `PATCH ${v1}/leads/${leadId}`,
    ]);
    expect(sent[1]?.body).toEqual({ kind: 'json', value: { organization_id: null } });
  });

  it('makes and links an organization or a person the lead does not have yet', async () => {
    const bare = lead({ person_id: null, organization_id: null });
    const linked = lead({ person_id: 603, organization_id: 513 });
    const { ctx, sent } = run([
      one(bare),
      one(org(513)),
      one(person(603)),
      one(linked),
      many([person(603)]),
      many([org(513)]),
    ]);
    await leads.update?.(ctx, id(leadId), { changes: { companyName: 'Example Co', lastName: 'Byron' }, options: {} });
    expect(sent.map(({ method, url }) => `${method} ${url}`).slice(0, 4)).toEqual([
      `GET ${v1}/leads/${leadId}`,
      `POST ${v2}/organizations`,
      `POST ${v2}/persons`,
      `PATCH ${v1}/leads/${leadId}`,
    ]);
    expect(sent[2]?.body).toEqual({ kind: 'json', value: { first_name: '', last_name: 'Byron', org_id: 513 } });
    expect(sent[3]?.body).toEqual({ kind: 'json', value: { person_id: 603, organization_id: 513 } });
  });

  it('deletes a lead, and answers not_found for an id that is not a lead id', async () => {
    const { ctx, sent } = run([{ success: true, data: { id: leadId } }]);
    expect(await leads.delete?.(ctx, id(leadId), {})).toEqual({ ok: true, value: undefined });
    expect(sent[0]).toMatchObject({ method: 'DELETE', url: `${v1}/leads/${leadId}` });
    expect(await leads.delete?.(ctx, id('12'), {})).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(await leads.update?.(ctx, id('12'), { changes: {}, options: {} })).toMatchObject({
      ok: false,
      error: { code: 'not_found' },
    });
    expect(sent).toHaveLength(1);
  });
});

describe('leads: failures', () => {
  const down = { ok: false, error: { code: 'unavailable', message: 'down', retryable: true } } as const;
  const noView: FieldCache = { ...leadFields, definitions: async () => down };
  const badOwner = LeadUpdate.parse({ ownerId: 'abc' });
  const badCustom = LeadUpdate.parse({ customFields: { [sizeKey]: { type: 'boolean', value: true } } });
  const invalid = { ok: false, error: { code: 'validation_failed' } };
  const unreadable = { ok: false, error: { code: 'response_invalid' } };

  it.each([
    { at: 'the organization', bodies: [], changes: { firstName: 'Ada', companyName: 'Example Co' }, calls: 1 },
    { at: 'the person, with nothing made before it', bodies: [], changes: { lastName: 'Byron' }, calls: 1 },
    { at: 'a check of the owner id', bodies: [], changes: { lastName: 'Byron', ...badOwner }, calls: 0 },
    { at: 'a check of a custom field', bodies: [], changes: { lastName: 'Byron', ...badCustom }, calls: 0 },
  ])('stops a create at $at', async ({ bodies, changes, calls }) => {
    const { ctx, sent } = run(bodies, leadFields);
    const got = await leads.create?.(ctx, LeadCreate.parse(changes));
    expect(got).toMatchObject(calls === 0 ? invalid : unreadable);
    expect(got?.ok === false && got.error.partial).toBeFalsy();
    expect(sent).toHaveLength(calls);
  });

  it.each([
    { at: 'the read of the lead', bodies: [], changes: { firstName: 'Ada' }, calls: 1 },
    { at: 'the organization', bodies: [one(lead())], changes: { companyName: 'Example Co' }, calls: 2 },
    { at: 'the person', bodies: [one(lead())], changes: { firstName: 'Ada' }, calls: 2 },
    { at: 'a new person', bodies: [one(lead({ person_id: null }))], changes: { firstName: 'Ada' }, calls: 2 },
    { at: 'the lead', bodies: [one(lead())], changes: { ownerId: '78' }, calls: 2 },
  ])('stops an update at $at', async ({ bodies, changes, calls }) => {
    const { ctx, sent } = run(bodies);
    const got = await leads.update?.(ctx, id(leadId), { changes: LeadUpdate.parse(changes), options: {} });
    expect(got).toMatchObject(unreadable);
    expect(sent).toHaveLength(calls);
  });

  it('stops an update with an owner id that is not one before it writes', async () => {
    const { ctx, sent } = run([one(lead())]);
    expect(await leads.update?.(ctx, id(leadId), { changes: badOwner, options: {} })).toMatchObject(invalid);
    expect(sent).toHaveLength(1);
  });

  it('reads the lead again without a write when an update changes nothing', async () => {
    const { ctx, sent } = run([one(lead()), many([person(601)]), many([org(512)])]);
    const got = await leads.update?.(ctx, id(leadId), { changes: {}, options: {} });
    expect(got).toEqual({ ok: true, value: read });
    expect(sent.map(({ method }) => method)).toEqual(['GET', 'GET', 'GET']);
  });

  it('passes on a failure to read the field definitions, before any write', async () => {
    const created = run([], noView);
    expect(await leads.create?.(created.ctx, { lastName: 'Byron' })).toEqual(down);
    expect(created.sent).toHaveLength(0);
    const updated = run([one(lead())], noView);
    expect(await leads.update?.(updated.ctx, id(leadId), { changes: {}, options: {} })).toEqual(down);
    expect(await leads.get?.(run([one(lead())], noView).ctx, id(leadId), {})).toEqual(down);
    expect(await leads.list?.(run([], noView).ctx, {})).toEqual(down);
  });

  it('passes on a failure to read a page, or the person or the organization of a lead', async () => {
    expect(await leads.list?.(run([]).ctx, {})).toMatchObject(unreadable);
    expect(await leads.get?.(run([one(lead())]).ctx, id(leadId), {})).toMatchObject(unreadable);
    const noOrganization = run([one(lead()), many([person(601)])]);
    expect(await leads.get?.(noOrganization.ctx, id(leadId), {})).toMatchObject(unreadable);
    expect(noOrganization.sent).toHaveLength(3);
  });

  it('passes on a failure to delete', async () => {
    const { http } = fakeHttp([]);
    const failing: HttpClient = { ...http, text: async () => down };
    expect(await leads.delete?.(callContext(failing), id(leadId), {})).toEqual(down);
  });
});

describe('leads: edges', () => {
  it('reads an empty page, and persons and organizations Pipedrive no longer has', async () => {
    const empty = { success: true, data: null, additional_data: { next_cursor: null } };
    expect(await leads.list?.(run([{ ...page([]), data: null }]).ctx, {})).toEqual({ ok: true, value: { items: [] } });
    const got = await leads.get?.(run([one(lead()), empty, empty]).ctx, id(leadId), {});
    expect(got).toMatchObject({ ok: true, value: { emails: [], phones: [] } });
    expect(got?.ok && got.value.companyName).toBeUndefined();
  });

  it('names a lead without a title by its person, and one with neither by its id', async () => {
    const named = await leads.get?.(
      run([one(lead({ title: '' })), many([person(601)]), many([org(512)])]).ctx,
      id(leadId),
      {},
    );
    expect(named?.ok && named.value.name).toBe('Ada Lovelace');
    const bare = lead({ title: '', person_id: null, organization_id: null });
    const unnamed = await leads.get?.(run([one(bare)]).ctx, id(leadId), {});
    expect(unnamed?.ok && unnamed.value.name).toBe(leadId);
  });

  it('sends a money custom field without a currency as the amount alone', async () => {
    const { ctx, sent } = run([one(lead()), one(lead()), many([person(601)]), many([org(512)])]);
    const changes = LeadUpdate.parse({ customFields: { [budgetKey]: { type: 'money', value: { amount: '5' } } } });
    await leads.update?.(ctx, id(leadId), { changes, options: {} });
    expect(sent[1]?.body).toEqual({ kind: 'json', value: { [budgetKey]: 5 } });
  });

  it('makes a new person outside any organization for a lead that has neither', async () => {
    const bare = lead({ person_id: null, organization_id: null });
    const { ctx, sent } = run([one(bare), one(person(603)), one(lead({ person_id: 603, organization_id: null }))]);
    await leads.update?.(ctx, id(leadId), { changes: { lastName: 'Byron' }, options: {} });
    expect(sent[1]?.body).toEqual({ kind: 'json', value: { first_name: '', last_name: 'Byron' } });
    expect(sent[2]?.body).toEqual({ kind: 'json', value: { person_id: 603 } });
  });
});
