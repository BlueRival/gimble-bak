import { describe, expect, it } from 'vitest';
import { Deal, DealUpdate } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { dealOf, dealSent } from '../../src/map/deal.js';
import { VendorDeal } from '../../src/vendor/deal.js';

const view = { definitions: [], settings: TenantSettings.parse({ defaultCurrency: 'EUR' }) };

/** The deal of the docs sample for GET /api/v2/deals. */
const sample = {
  id: 1,
  title: 'Deal Title',
  creator_user_id: 1,
  owner_id: 1,
  value: 200,
  person_id: 1,
  org_id: 1,
  stage_id: 1,
  pipeline_id: 1,
  currency: 'USD',
  archive_time: '2021-01-01T00:00:00Z',
  add_time: '2021-01-01T00:00:00Z',
  update_time: '2021-01-01T00:00:00Z',
  stage_change_time: '2021-01-01T00:00:00Z',
  status: 'open',
  is_archived: false,
  is_deleted: false,
  probability: 90,
  lost_reason: 'Lost Reason',
  visible_to: 7,
  close_time: '2021-01-01T00:00:00Z',
  won_time: '2021-01-01T00:00:00Z',
  lost_time: '2021-01-01T00:00:00Z',
  local_won_date: '2021-01-01',
  local_lost_date: '2021-01-01',
  local_close_date: '2021-01-01',
  expected_close_date: '2021-01-02',
  label_ids: [1, 2, 3],
  origin: 'ManuallyCreated',
  origin_id: null,
  channel: 52,
  channel_id: 'Jun23 Billboards',
  source_lead_id: '35b0d604-eb0d-42d0-be11-eac8832051f0',
  acv: 120,
  arr: 120,
  mrr: 10,
  custom_fields: {},
};
const read = (changes: object = {}) => dealOf(VendorDeal.parse({ ...sample, ...changes }), view);
const sent = (changes: object, clear: readonly string[] = []) => dealSent(DealUpdate.parse(changes), view, clear);

describe('dealOf', () => {
  it('reads the docs sample into a valid deal', () => {
    const deal = read();
    expect(Deal.safeParse(deal).success).toBe(true);
    expect(deal).toMatchObject({
      id: '1',
      name: 'Deal Title',
      amount: { amount: '200', currency: 'USD' },
      probability: '90',
      closeDate: '2021-01-02',
      lostReason: 'Lost Reason',
      companyId: '1',
      ownerId: '1',
      source: 'ManuallyCreated',
      pipelineId: '1',
      stageId: '1',
      outcome: 'open',
      contactIds: ['1'],
      status: 'active',
      createdAt: '2021-01-01T00:00:00Z',
    });
  });

  it('reports no close moment while the deal is open', () => {
    expect(read().closedAt).toBeUndefined();
  });

  it('reads a won deal with the close date and moment it closed on', () => {
    const deal = read({ status: 'won', local_close_date: '2021-03-04', close_time: '2021-03-04T10:00:00Z' });
    expect(deal).toMatchObject({ outcome: 'won', closeDate: '2021-03-04', closedAt: '2021-03-04T10:00:00Z' });
  });

  it('reads a lost deal from its status and keeps the real stage', () => {
    expect(read({ status: 'lost', stage_id: 4 })).toMatchObject({ outcome: 'lost', stageId: '4' });
  });

  it('reads an archived deal as archived', () => {
    expect(read({ is_archived: true }).status).toBe('archived');
  });

  it('reads the amount in the default currency when the deal names none, and none when it has no value', () => {
    expect(read({ currency: null }).amount).toEqual({ amount: '200', currency: 'EUR' });
    expect(read({ value: null }).amount).toBeUndefined();
  });

  it('reads a deal with no person, company or probability', () => {
    const deal = read({ person_id: null, org_id: null, probability: null, lost_reason: null });
    expect(deal.contactIds).toEqual([]);
    expect(deal).not.toHaveProperty('companyId');
    expect(deal).not.toHaveProperty('probability');
    expect(deal).not.toHaveProperty('lostReason');
  });

  it('reads a deal without a title as an empty name', () => {
    expect(read({ title: null }).name).toBe('');
  });
});

describe('dealSent', () => {
  it('sends the fields of a deal under their Pipedrive names', () => {
    const body = sent({
      name: 'Big deal',
      amount: { amount: '1500.5', currency: 'USD' },
      probability: '40',
      closeDate: '2027-01-31',
      lostReason: 'Price',
      companyId: '5',
      ownerId: '7',
      pipelineId: '2',
      stageId: '9',
      contactIds: ['11'],
    });
    expect(body).toEqual({
      ok: true,
      value: {
        title: 'Big deal',
        value: 1500.5,
        currency: 'USD',
        probability: 40,
        expected_close_date: '2027-01-31',
        lost_reason: 'Price',
        org_id: 5,
        owner_id: 7,
        pipeline_id: 2,
        stage_id: 9,
        status: 'open',
        person_id: 11,
      },
    });
  });

  it('sets the status for a won or lost stage and sends no stage', () => {
    expect(sent({ stageId: 'won:2' })).toEqual({ ok: true, value: { status: 'won' } });
    expect(sent({ stageId: 'lost:2', pipelineId: '2' })).toEqual({
      ok: true,
      value: { status: 'lost', pipeline_id: 2 },
    });
  });

  it('refuses a won or lost stage of another pipeline than the one sent', () => {
    const body = sent({ stageId: 'won:3', pipelineId: '2' });
    expect(body).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
  });

  it('refuses a stage id that is not a Pipedrive id', () => {
    expect(sent({ stageId: 'won:x' })).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
    expect(sent({ stageId: 'first' })).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
  });

  it('refuses more than one contact, and sends no person for none', () => {
    expect(sent({ contactIds: ['1', '2'] })).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
    expect(sent({ contactIds: [] })).toEqual({ ok: true, value: { person_id: null } });
  });

  it('sends an amount with no currency as a value alone', () => {
    expect(sent({ amount: { amount: '10' } })).toEqual({ ok: true, value: { value: 10 } });
  });

  it('sends null for the fields to clear', () => {
    const body = sent({}, ['amount', 'closeDate', 'companyId', 'contactIds']);
    expect(body).toEqual({
      ok: true,
      value: { value: null, expected_close_date: null, org_id: null, person_id: null },
    });
  });

  it('sends custom fields under custom_fields', () => {
    const body = sent({ customFields: { a1: { type: 'text', value: 'x' } } });
    expect(body).toEqual({ ok: true, value: { custom_fields: { a1: 'x' } } });
  });
});
