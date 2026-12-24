import { CurrencyCode, DealUpdate, FieldDefinition } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { dealColumns, dealOf, dealSent } from '../../src/map/deal.js';
import { SObject } from '../../src/vendor/sobject.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'deal',
    key,
    label: key,
    type,
    custom: false,
    required: false,
    readOnly: false,
    ...rest,
  });

/** The fields of an org with one currency and a custom field. */
const definitions = [
  define('Id', 'text', { unifiedField: 'id', readOnly: true }),
  define('Name', 'text', { unifiedField: 'name' }),
  define('Amount', 'money', { unifiedField: 'amount' }),
  define('Probability', 'percent', { unifiedField: 'probability' }),
  define('CloseDate', 'date', { unifiedField: 'closeDate' }),
  define('StageName', 'enum', { unifiedField: 'stageId', options: [{ key: 'Prospecting', label: 'P', active: true }] }),
  define('IsClosed', 'boolean', { unifiedField: 'outcome', readOnly: true }),
  define('IsWon', 'boolean', { unifiedField: 'outcome', readOnly: true }),
  define('AccountId', 'reference', { unifiedField: 'companyId' }),
  define('OwnerId', 'reference', { unifiedField: 'ownerId' }),
  define('LeadSource', 'enum', { unifiedField: 'source', options: [{ key: 'Web', label: 'Web', active: true }] }),
  define('ContactId', 'reference', { readOnly: true }),
  define('NextStep', 'text'),
];
const view = { definitions, settings: TenantSettings.parse({ defaultCurrency: 'USD' }) };

const first = '003000000000001AAA';
const second = '003000000000002AAA';

const roles = (...rows: readonly (readonly [string, boolean])[]) => ({
  totalSize: rows.length,
  done: true,
  records: rows.map(([ContactId, IsPrimary]) => ({
    attributes: { type: 'OpportunityContactRole' },
    ContactId,
    IsPrimary,
  })),
});

const deal = (extra: object = {}) =>
  SObject.parse({
    attributes: { type: 'Opportunity', url: '/services/data/v67.0/sobjects/Opportunity/006000000000001AAA' },
    Id: '006000000000001AAA',
    CreatedDate: '2026-01-02T03:04:05.000+0000',
    SystemModstamp: '2026-02-03T04:05:06.000+0000',
    Name: 'Example renewal',
    Amount: 1500.5,
    Probability: 10,
    CloseDate: '2026-06-30',
    StageName: 'Prospecting',
    IsClosed: false,
    IsWon: false,
    AccountId: '001000000000001AAA',
    OwnerId: '005000000000001AAA',
    LeadSource: 'Web',
    ContactId: second,
    NextStep: 'Call back',
    OpportunityContactRoles: roles([first, false], [second, true]),
    ...extra,
  });

describe('dealOf', () => {
  it('maps an open deal, with the primary contact first', () => {
    expect(dealOf(deal(), view)).toEqual({
      id: '006000000000001AAA',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-02-03T04:05:06.000Z',
      customFields: {
        ContactId: { type: 'reference', value: { id: second } },
        NextStep: { type: 'text', value: 'Call back' },
      },
      name: 'Example renewal',
      amount: { amount: '1500.5', currency: 'USD' },
      probability: '10',
      closeDate: '2026-06-30',
      companyId: '001000000000001AAA',
      ownerId: '005000000000001AAA',
      source: 'Web',
      pipelineId: 'default',
      stageId: 'Prospecting',
      outcome: 'open',
      contactIds: [second, first],
      status: 'active',
    });
  });

  it('reads a won deal from a closed stage that is won', () => {
    expect(dealOf(deal({ IsClosed: true, IsWon: true }), view).outcome).toBe('won');
  });

  it('reads a lost deal from a closed stage that is not won', () => {
    expect(dealOf(deal({ IsClosed: true, IsWon: false }), view).outcome).toBe('lost');
  });

  it('gives no contacts when the deal has no contact roles', () => {
    expect(dealOf(deal({ OpportunityContactRoles: null }), view).contactIds).toEqual([]);
  });

  it('reads the amount in the currency of the record when it has one', () => {
    expect(dealOf(deal({ CurrencyIsoCode: 'EUR' }), view).amount).toEqual({ amount: '1500.5', currency: 'EUR' });
  });

  it('names a deal with no name by its id', () => {
    expect(dealOf(deal({ Name: null }), view).name).toBe('006000000000001AAA');
  });

  it('leaves out what the deal does not have', () => {
    const bare = dealOf(
      SObject.parse({ Id: '006000000000002AAA', Name: 'Bare', StageName: 'Prospecting', Amount: null }),
      view,
    );
    expect(bare).toEqual({
      id: '006000000000002AAA',
      customFields: {},
      name: 'Bare',
      pipelineId: 'default',
      stageId: 'Prospecting',
      outcome: 'open',
      contactIds: [],
      status: 'active',
    });
  });
});

const sent = (changes: object, clear: readonly string[] = []) => dealSent(DealUpdate.parse(changes), view, clear);

describe('dealSent', () => {
  it('sends no opportunity field for the contacts: their roles are written apart', () => {
    const got = sent({ contactIds: ['003000000000001AAA'] }, ['contactIds', 'source']);
    expect(got).toEqual({ ok: true, value: { LeadSource: null } });
  });

  it('sends every writable field to the field behind it, and leaves the pipeline out', () => {
    const got = sent({
      name: 'Example renewal',
      amount: { amount: '99.5', currency: 'USD' },
      probability: '25',
      closeDate: '2026-07-01',
      companyId: '001000000000001AAA',
      ownerId: '005000000000001AAA',
      source: 'Web',
      pipelineId: 'default',
      stageId: 'Negotiation',
      customFields: { NextStep: { type: 'text', value: 'Send the quote' } },
    });
    expect(got).toEqual({
      ok: true,
      value: {
        Name: 'Example renewal',
        Amount: 99.5,
        Probability: 25,
        CloseDate: '2026-07-01',
        AccountId: '001000000000001AAA',
        OwnerId: '005000000000001AAA',
        LeadSource: 'Web',
        StageName: 'Negotiation',
        NextStep: 'Send the quote',
      },
    });
  });

  it('sets the currency of the opportunity with its amount when the org has several currencies', () => {
    const multi = { ...view, definitions: [...definitions, define('CurrencyIsoCode', 'enum')] };
    const got = dealSent(DealUpdate.parse({ amount: { amount: '7', currency: 'EUR' } }), multi, []);
    expect(got).toEqual({ ok: true, value: { Amount: 7, CurrencyIsoCode: 'EUR' } });
  });

  it('refuses an amount in another currency than the org', () => {
    const got = sent({ amount: { amount: '1', currency: CurrencyCode.parse('EUR') } });
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'amount' }] } });
  });

  it('empties the fields to clear', () => {
    expect(sent({}, ['source', 'amount', 'probability'])).toEqual({
      ok: true,
      value: { LeadSource: null, Amount: null, Probability: null },
    });
  });
});

describe('dealColumns', () => {
  it('reads the contact roles of each deal with it', () => {
    expect(dealColumns(['Id', 'Name'])).toEqual([
      'Id',
      'Name',
      '(SELECT ContactId, IsPrimary FROM OpportunityContactRoles)',
    ]);
  });
});
