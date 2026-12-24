import { describe, expect, it } from 'vitest';
import { type LeadConvert, LocalDate, RemoteId } from '@gimble/server';
import type { CallContext } from '@gimble/server/connector';
import { leads } from '../../src/lead.js';
import { callContext, fakeHttp } from './http.js';

const leadId = 'adf21080-0e10-11eb-879b-05d71fb426ec';
const conversionId = '5c3d9021-6b7e-11ef-8b4d-1b2c3d4e5f60';
const v1 = 'https://api.pipedrive.com/api/v1';
const v2 = 'https://api.pipedrive.com/api/v2';

const lead = (more: object = {}) => ({
  id: leadId,
  title: 'Ann Example',
  owner_id: 77,
  person_id: 601,
  organization_id: 512,
  deal_id: null,
  expected_close_date: null,
  add_time: '2026-01-02T03:04:05.000Z',
  update_time: '2026-02-03T04:05:06.000Z',
  ...more,
});
const one = (data: object) => ({ success: true, data });
const started = one({ conversion_id: conversionId });
const status = (value: string, more: object = {}) => one({ conversion_id: conversionId, status: value, ...more });
const done = status('completed', { deal_id: 901, lead_id: leadId });

/** A call context whose clock never waits, so the poll of the conversion runs without real time. */
const run = (bodies: readonly object[]) => {
  const { http, sent } = fakeHttp(bodies);
  const ctx: CallContext = { ...callContext(http), clock: { now: () => 0, sleep: async () => undefined } };
  return { ctx, sent };
};
const convert = (ctx: CallContext, input: LeadConvert, id = leadId) => leads.convert?.(ctx, RemoteId.parse(id), input);
const linked: LeadConvert = { contact: { mode: 'create' }, company: { mode: 'create' }, deal: { name: 'Ann Example' } };
const calls = (sent: ReturnType<typeof run>['sent']) =>
  sent.map(({ method, url, body, retrySafe }) => ({
    method,
    url,
    body: body?.kind === 'json' ? body.value : body,
    retrySafe,
  }));

describe('leads: convert', () => {
  it('converts a lead into a deal with its own person and organization, and waits for the deal', async () => {
    const { ctx, sent } = run([one(lead()), started, status('not_started'), status('running'), done]);
    expect(await convert(ctx, linked)).toEqual({
      ok: true,
      value: { contactId: '601', companyId: '512', dealId: '901' },
    });
    expect(calls(sent)).toEqual([
      { method: 'GET', url: `${v1}/leads/${leadId}`, body: undefined, retrySafe: true },
      { method: 'POST', url: `${v2}/leads/${leadId}/convert/deal`, body: {}, retrySafe: false },
      ...[1, 2, 3].map(() => ({
        method: 'GET',
        url: `${v2}/leads/${leadId}/convert/status/${conversionId}`,
        body: undefined,
        retrySafe: true,
      })),
    ]);
  });

  it('sets the lead to what the deal should have before it converts, and sends the stage', async () => {
    const { ctx, sent } = run([one(lead()), one(lead()), started, done]);
    const input: LeadConvert = {
      contact: { mode: 'existing', id: RemoteId.parse('602') },
      company: { mode: 'existing', id: RemoteId.parse('513') },
      deal: {
        name: 'Big order',
        stageId: RemoteId.parse('5'),
        pipelineId: RemoteId.parse('2'),
        closeDate: LocalDate.parse('2027-03-01'),
      },
      ownerId: RemoteId.parse('78'),
    };
    expect(await convert(ctx, input)).toEqual({
      ok: true,
      value: { contactId: '602', companyId: '513', dealId: '901' },
    });
    expect(calls(sent).slice(1, 3)).toEqual([
      {
        method: 'PATCH',
        url: `${v1}/leads/${leadId}`,
        body: {
          title: 'Big order',
          person_id: 602,
          organization_id: 513,
          owner_id: 78,
          expected_close_date: '2027-03-01',
        },
        retrySafe: true,
      },
      { method: 'POST', url: `${v2}/leads/${leadId}/convert/deal`, body: { stage_id: 5 }, retrySafe: false },
    ]);
  });

  it('sends the pipeline when no stage is given', async () => {
    const { ctx, sent } = run([one(lead()), started, done]);
    const input = { ...linked, deal: { name: 'Ann Example', pipelineId: RemoteId.parse('2') } };
    expect(await convert(ctx, input)).toMatchObject({ ok: true });
    expect(calls(sent)[1]).toMatchObject({ method: 'POST', body: { pipeline_id: 2 } });
  });

  it('unlinks the organization when the deal is to have no company', async () => {
    const { ctx, sent } = run([one(lead()), one(lead()), started, done]);
    expect(await convert(ctx, { ...linked, company: { mode: 'none' } })).toEqual({
      ok: true,
      value: { contactId: '601', dealId: '901' },
    });
    expect(calls(sent)[1]).toMatchObject({ method: 'PATCH', body: { organization_id: null } });
  });

  it('leaves the organization out of the result when the lead has none and none is asked for', async () => {
    const { ctx, sent } = run([one(lead({ organization_id: null })), started, done]);
    expect(await convert(ctx, { ...linked, company: { mode: 'none' } })).toEqual({
      ok: true,
      value: { contactId: '601', dealId: '901' },
    });
    expect(sent).toHaveLength(3);
  });

  it('leaves the lead as it stands when no deal is given', async () => {
    const { ctx, sent } = run([one(lead({ title: null })), started, done]);
    const input = { contact: { mode: 'create' }, company: { mode: 'create' } } as const;
    expect(await convert(ctx, input)).toEqual({
      ok: true,
      value: { contactId: '601', companyId: '512', dealId: '901' },
    });
    expect(sent).toHaveLength(3);
  });

  it.each([
    { at: 'contact.mode', input: linked, current: { person_id: null } },
    { at: 'company.mode', input: linked, current: { organization_id: null } },
    { at: 'contact.id', input: { ...linked, contact: { mode: 'existing', id: RemoteId.parse('x') } }, current: {} },
    { at: 'company.id', input: { ...linked, company: { mode: 'existing', id: RemoteId.parse('y') } }, current: {} },
    { at: 'ownerId', input: { ...linked, ownerId: RemoteId.parse('z') }, current: {} },
    { at: 'deal.stageId', input: { ...linked, deal: { name: 'D', stageId: RemoteId.parse('won:1') } }, current: {} },
    { at: 'deal.stageId', input: { ...linked, deal: { name: 'D', stageId: RemoteId.parse('s') } }, current: {} },
    { at: 'deal.pipelineId', input: { ...linked, deal: { name: 'D', pipelineId: RemoteId.parse('p') } }, current: {} },
  ] satisfies readonly { at: string; input: LeadConvert; current: object }[])(
    'refuses $at before any change',
    async ({ at, input, current }) => {
      const { ctx, sent } = run([one(lead(current))]);
      expect(await convert(ctx, input)).toMatchObject({
        ok: false,
        error: { code: 'validation_failed', issues: [{ path: at }] },
      });
      expect(sent).toHaveLength(1);
    },
  );

  it('refuses a lead that was converted already, without a change', async () => {
    const { ctx, sent } = run([one(lead({ deal_id: 900 }))]);
    expect(await convert(ctx, linked)).toMatchObject({ ok: false, error: { code: 'rejected', retryable: false } });
    expect(sent).toHaveLength(1);
  });

  it.each(['failed', 'rejected'])('answers rejected when the conversion %s', async (ended) => {
    const { ctx } = run([one(lead()), started, status(ended)]);
    expect(await convert(ctx, linked)).toMatchObject({ ok: false, error: { code: 'rejected', retryable: false } });
  });

  it('answers not_found for an id that is not a lead id, without a call', async () => {
    const { ctx, sent } = run([]);
    expect(await convert(ctx, linked, '42')).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(sent).toHaveLength(0);
  });

  it.each([
    { at: 'the read of the lead', bodies: [{}] },
    { at: 'the change of the lead', bodies: [one(lead()), {}] },
    { at: 'the start of the conversion', bodies: [one(lead()), {}] },
    { at: 'the status of the conversion', bodies: [one(lead()), started, { success: true }] },
  ])('passes on a failure of $at', async ({ at, bodies }) => {
    const { ctx } = run(bodies);
    const input = at === 'the change of the lead' ? { ...linked, deal: { name: 'Renamed' } } : linked;
    expect(await convert(ctx, input)).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
  });
});
