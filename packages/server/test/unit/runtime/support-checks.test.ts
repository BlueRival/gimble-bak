import { describe, expect, it, vi } from 'vitest';
import type { ObjectHandlers } from '../../../src/contract/connector.js';
import { fail } from '../../../src/contract/outcome.js';
import { RemoteId } from '../../../src/model/primitives.js';
import type { Features } from '../../../src/runtime/support.js';
import { pipeline } from '../../samples/deals.js';
import { features, field } from '../../samples/features.js';
import { definition } from '../../samples/fields.js';
import { handlers } from '../../support/deal-handlers.js';
import { openCrm } from '../../support/open-crm.js';

const settings = async () => ({ ok: true as const, value: {} });

/** A connection whose deals support only what `changes` leaves. */
async function limited(changes: Partial<Features> = {}) {
  const deal = handlers();
  const narrow = vi.fn(async () => ({ ok: true as const, value: { deal: features(changes) } }));
  const opened = await openCrm({ objects: { deal }, version: { features: { deal: features(changes) }, narrow } });
  return { ...opened, deal, narrow };
}

describe('what a connection does not support', () => {
  it('is refused without asking the CRM anything', async () => {
    const { crm, narrow } = await limited({ modifiedSince: 'none', optimisticConcurrency: false });
    const results = [
      await crm.deals.list({ modifiedSince: '2025-12-31T00:00:00Z' }),
      await crm.deals.search({ field: 'email', value: 'a@example.com' }),
      await crm.deals.create({ name: 'a', amount: { amount: '1' } }),
      await crm.deals.update('d-1', { ownerId: 'u-1' }, { expectedVersion: '3' }),
      await crm.deals.delete('d-1', { expectedVersion: '3' }),
    ];
    for (const result of results) expect(result).toMatchObject({ ok: false, error: { code: 'unsupported' } });
    expect(narrow).not.toHaveBeenCalled();
  });

  it('includes a field that the tenant made read-only', async () => {
    const deal = handlers();
    const list = async () => ({
      ok: true as const,
      value: { items: [definition({ unifiedField: 'ownerId', readOnly: true })] },
    });
    const { crm } = await openCrm({ objects: { deal }, version: { fields: { list, settings } } });
    expect(await crm.deals.create({ name: 'a', ownerId: 'u-1' })).toMatchObject({ ok: false });
    expect(await crm.deals.create({ name: 'a' })).toMatchObject({ ok: true });
    expect(deal.create).toHaveBeenCalledTimes(1);
  });

  it('does not accept a unified field as a custom field to read', async () => {
    const list = async () => ({ ok: true as const, value: { items: [definition({ unifiedField: 'ownerId' })] } });
    const { crm } = await openCrm({ objects: { deal: handlers() }, version: { fields: { list, settings } } });
    const refused = await crm.deals.get('d-1', { fields: ['tier'] });
    expect(refused).toMatchObject({ error: { issues: [{ path: 'fields.0' }] } });
  });
});

it('a stage is left to the CRM when the connection has no pipelines', async () => {
  const deal = handlers();
  const fields = { name: field(), stageId: field() };
  const { crm } = await openCrm({ objects: { deal }, version: { features: { deal: features({ fields }) } } });
  expect(await crm.deals.update('d-1', { stageId: 's-9' })).toMatchObject({ ok: true });
});

it('a call gives the failure of the token refresh', async () => {
  const refresh = async () => fail('auth_required', 'Connect the account again.');
  const { crm, clock } = await openCrm({ objects: { deal: handlers() }, auth: { refresh } });
  clock.advance(7_200_000);
  expect(await crm.deals.get('d-1')).toMatchObject({ error: { code: 'auth_required' } });
});

it('a delete gives no value, whatever the connector returns', async () => {
  const junk: { ok: true; value: undefined; note: string } = { ok: true, value: undefined, note: 'from the vendor' };
  const { crm } = await openCrm({ objects: { deal: { ...handlers(), delete: async () => junk } } });
  expect(await crm.deals.delete('d-1')).toStrictEqual({ ok: true, value: undefined });
});

describe('converting a lead', () => {
  type Convert = NonNullable<NonNullable<ObjectHandlers['lead']>['convert']>;
  const result = { contactId: RemoteId.parse('c-1') };
  const input = { contact: { mode: 'create' }, company: { mode: 'none' } } as const;

  async function setUp() {
    const convert = vi.fn<Convert>(async () => ({ ok: true, value: result }));
    const list = async () => ({ ok: true as const, value: { items: [pipeline()] } });
    const lead = features({ convertRequires: ['deal.closeDate'] });
    const opened = await openCrm({
      objects: { lead: { convert }, pipeline: { list } },
      version: { features: { lead, pipeline: features() } },
    });
    return { ...opened, convert };
  }

  it('passes the choices on and gives the ids of what was made', async () => {
    const { crm, convert } = await setUp();
    expect(await crm.leads.convert('l-1', input)).toEqual({ ok: true, value: result });
    expect(convert.mock.calls[0]?.slice(1)).toEqual(['l-1', input]);
  });

  it('does not pass on a result that breaks the model', async () => {
    const { crm, convert } = await setUp();
    convert.mockResolvedValue({ ok: true, value: JSON.parse('{ "dealId": "d-1" }') });
    expect(await crm.leads.convert('l-1', input)).toMatchObject({ error: { code: 'response_invalid' } });
  });

  it('refuses a missing close date and a stage that is not there', async () => {
    const { crm, convert } = await setUp();
    const undated = await crm.leads.convert('l-1', { ...input, deal: { name: 'a' } });
    expect(undated).toMatchObject({ error: { issues: [{ path: 'deal.closeDate' }] } });
    const misplaced = { name: 'a', closeDate: '2026-02-01', stageId: 's-9' };
    const lost = await crm.leads.convert('l-1', { ...input, deal: misplaced });
    expect(lost).toMatchObject({ error: { issues: [{ path: 'deal.stageId' }] } });
    expect(await crm.leads.convert('', input)).toMatchObject({ error: { issues: [{ path: 'id' }] } });
    expect(convert).not.toHaveBeenCalled();
  });
});
