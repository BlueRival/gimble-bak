// What the first live run against a Pipedrive sandbox showed on 2026-12-23, one test for each answer.
import { DealUpdate, MeetingUpdate, RemoteId } from '@gimble/server';
import { Credentials, TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { meetings } from '../../src/activity.js';
import { v1, v2 } from '../../src/api.js';
import { classify } from '../../src/classify.js';
import { companies } from '../../src/company.js';
import { contacts } from '../../src/contact.js';
import { dealFeatures, deals } from '../../src/deal.js';
import { pipedrive } from '../../src/index.js';
import { callSent } from '../../src/map/call.js';
import { companyOf, organizationSent } from '../../src/map/company.js';
import { dealSent } from '../../src/map/deal.js';
import { definitionOf } from '../../src/map/fields.js';
import { readValue } from '../../src/map/values.js';
import { narrow } from '../../src/narrow.js';
import { FieldPage } from '../../src/vendor/field.js';
import { Organization } from '../../src/vendor/organization.js';
import { callContext, fakeHttp } from './http.js';

const id = RemoteId.parse('5');
const one = (data: object) => ({ success: true, data });
const page = (data: readonly object[]) => ({ success: true, data, additional_data: { next_cursor: null } });

describe('addresses', () => {
  it('uses /v1 on the shared host, which has no leads under /api/v1, and /api/v1 on the host of a company', () => {
    const token = Credentials.parse({ kind: 'api_key', apiKey: 'k', attributes: {} });
    const own = { apiDomain: 'https://example-co.pipedrive.com' };
    const company = Credentials.parse({ kind: 'oauth', accessToken: 'a', attributes: own });
    expect(v1(token, 'leads')).toBe('https://api.pipedrive.com/v1/leads');
    expect(v2(token, 'deals')).toBe('https://api.pipedrive.com/api/v2/deals');
    expect(v1(company, 'leads')).toBe('https://example-co.pipedrive.com/api/v1/leads');
  });
});

describe('field definitions', () => {
  const done = {
    field_name: 'Done',
    field_code: 'done',
    field_type: 'enum',
    is_custom_field: false,
    options: [
      { id: false, label: 'To do' },
      { id: true, label: 'Done' },
    ],
  };

  it('reads a list whose option ids are true and false, and its value', () => {
    const [field] = FieldPage.parse({ data: [done], additional_data: null }).data ?? [];
    const definition = field === undefined ? undefined : definitionOf('task', field, {});
    expect(definition).toMatchObject({ type: 'enum', options: [{ key: 'false' }, { key: 'true' }] });
    expect(definition && readValue(definition, true, undefined)).toEqual({ type: 'enum', value: 'true' });
  });

  it('reads whole numbers and yes or no values', () => {
    const typeOf = (type: string) => definitionOf('deal', { ...done, field_type: type, options: null }, {}).type;
    expect([typeOf('int'), typeOf('boolean')]).toEqual(['number', 'boolean']);
  });
});

describe('deleted records', () => {
  it.each([
    ['company', companies, { id: 5, name: 'A' }],
    ['contact', contacts, { id: 5, name: 'A' }],
    ['deal', deals, { id: 5, title: 'A', pipeline_id: 1, stage_id: 1, status: 'open' }],
  ])('gives not_found for a deleted %s, which Pipedrive still returns for 30 days', async (_, handler, record) => {
    const get = (changes: object) =>
      handler.get?.(callContext(fakeHttp([one({ ...record, ...changes })]).http), id, {});
    expect(await get({ is_deleted: true })).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(await get({ is_deleted: false })).toMatchObject({ ok: true });
  });
});

describe('calls', () => {
  it('refuses a duration longer than Pipedrive keeps', () => {
    const view = { definitions: [], settings: TenantSettings.parse({}) };
    const sent = (minutes: number) => callSent({ durationSeconds: minutes * 60 }, view, { clear: [] });
    expect(sent(599_999)).toEqual({ ok: true, value: { duration: '9999:59' } });
    expect(sent(600_000)).toMatchObject({ ok: false, error: { issues: [{ path: 'durationSeconds' }] } });
  });
});

describe('meetings', () => {
  const meeting = {
    id: 5,
    type: 'meeting',
    subject: 'A',
    due_date: '2026-02-03',
    due_time: '15:00:00',
    duration: '00:30:00',
    add_time: '2026-01-01T00:00:00Z',
  };
  const attendees = (email: string) => [{ email, name: 'Ada' }];
  const update = async (changes: object, answer: object) => {
    const { http } = fakeHttp([one({ ...meeting, attendees: attendees('ada@example.com') }), one(answer)]);
    const edit = { changes: MeetingUpdate.parse(changes), options: {} };
    return meetings.update?.(callContext(http), id, edit);
  };

  it('keeps the attendees that the answer to an update leaves out', async () => {
    expect(await update({ subject: 'B' }, { ...meeting, subject: 'B' })).toMatchObject({
      ok: true,
      value: { subject: 'B', attendees: [{ email: 'ada@example.com' }] },
    });
  });

  it('gives the attendees that the update wrote', async () => {
    const changed = { ...meeting, attendees: attendees('bob@example.com') };
    const got = await update({ attendees: attendees('bob@example.com') }, changed);
    expect(got).toMatchObject({ ok: true, value: { attendees: [{ email: 'bob@example.com' }] } });
  });
});

describe('the lost reason of a deal', () => {
  const view = { definitions: [], settings: TenantSettings.parse({}) };
  const sent = (changes: object) => dealSent(DealUpdate.parse(changes), view, []);

  it('goes with a lost stage, and alone to a deal that is lost already', () => {
    const lost = { ok: true, value: { status: 'lost', lost_reason: 'Price' } };
    expect(sent({ stageId: 'lost:1', lostReason: 'Price' })).toEqual(lost);
    expect(sent({ lostReason: 'Price' })).toEqual({ ok: true, value: { lost_reason: 'Price' } });
  });

  it.each(['3', 'won:1'])('is refused with the stage %s, where Pipedrive drops it', (stageId) => {
    const got = sent({ stageId, lostReason: 'Price' });
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'lostReason' }] } });
  });

  it.each([
    ['open', undefined, { value: { title: 'B' } }],
    ['lost', undefined, { value: { title: 'B', lost_reason: '' } }],
    [undefined, '3', { value: { title: 'B', stage_id: 3, status: 'open' } }],
    [undefined, 'lost:1', { value: { title: 'B', status: 'lost', lost_reason: '' } }],
  ])('is emptied only on a lost deal: now %s, moved to %s', async (status, stageId, body) => {
    const deal = one({ id: 5, title: 'A', pipeline_id: 1, stage_id: 1, status });
    const { http, sent: requests } = fakeHttp(status === undefined ? [deal] : [deal, deal]);
    const changes = DealUpdate.parse({ name: 'B', ...(stageId === undefined ? {} : { stageId }) });
    await deals.update?.(callContext(http), id, { changes, options: { clear: ['lostReason'] } });
    expect(requests.at(-1)?.body).toEqual({ kind: 'json', ...body });
  });

  it('is not emptied when the deal cannot be read, and nothing is sent', async () => {
    const { http, sent: requests } = fakeHttp([one({ id: 5, is_deleted: true, pipeline_id: 1, stage_id: 1 })]);
    const got = await deals.update?.(callContext(http), id, { changes: {}, options: { clear: ['lostReason'] } });
    expect(got).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(requests).toHaveLength(1);
  });

  it('is refused on a create that names no stage, because a new deal is open', async () => {
    const { http, sent: requests } = fakeHttp([]);
    const got = await deals.create?.(callContext(http), { name: 'A', lostReason: 'Price' });
    expect(got).toMatchObject({ ok: false, error: { issues: [{ path: 'lostReason' }] } });
    expect(requests).toEqual([]);
  });
});

describe('emptying fields', () => {
  const view = { definitions: [], settings: TenantSettings.parse({}) };

  it('sends each deal and company field the empty value Pipedrive takes for it', () => {
    const deal = dealSent({}, view, ['closeDate', 'lostReason', 'companyId', 'contactIds', 'probability']);
    const empty = { expected_close_date: '', lost_reason: '', org_id: null, person_id: null, probability: null };
    expect(deal).toEqual({ ok: true, value: empty });
    const company = organizationSent({}, view, ['website', 'industry', 'addresses']);
    expect(company).toEqual({ ok: true, value: { website: '', industry: 0, address: {} } });
  });

  it('reads the emptied fields as absent', () => {
    const company = companyOf(Organization.parse({ id: 5, name: 'A', website: '', industry: 0 }), view);
    expect(company).not.toHaveProperty('industry');
    expect(company).not.toHaveProperty('website');
  });
});

describe('refusals', () => {
  const answer = (status: number, error: string, headers: Record<string, string> = {}) =>
    classify({ status, headers, bodyText: JSON.stringify({ success: false, error }) });

  it('waits as long as a 429 asks for', () => {
    const got = answer(429, 'request over limit', { 'x-ratelimit-remaining': '0', 'retry-after': '2' });
    expect(got).toMatchObject({ kind: 'retry', reason: 'rate_limited', afterMs: 2000 });
  });

  it('reads a 400 without a reason as validation_failed', () => {
    const got = classify({ status: 400, headers: {}, bodyText: '' });
    expect(got).toMatchObject({ kind: 'error', error: { code: 'validation_failed' } });
  });

  it.each(['Deal is already deleted', 'Cannot update a deleted deal.'])('reads "%s" as not_found', (error) => {
    expect(answer(400, error)).toMatchObject({ kind: 'error', error: { code: 'not_found' } });
  });
});

describe('narrow', () => {
  const features = { deal: dealFeatures };
  const pipeline = (enabled: boolean) => ({ id: 1, order_nr: 1, is_deal_probability_enabled: enabled });
  const probability = async (bodies: readonly object[]) => {
    const got = await narrow(callContext(fakeHttp(bodies).http), features);
    return got.ok ? got.value.deal?.fields.probability.writable : got.error.code;
  };

  it('lets a probability be written when a pipeline has it turned on', async () => {
    expect(pipedrive.configure({}).versions['v2']?.narrow).toBe(narrow);
    expect(await probability([page([pipeline(false), pipeline(true)])])).toBe('always');
  });

  it('lets no probability be written when no pipeline has it turned on, and passes on a failed read', async () => {
    expect(await probability([page([pipeline(false)])])).toBe('never');
    expect(await probability([{ refused: true }])).toBe('response_invalid');
  });
});
