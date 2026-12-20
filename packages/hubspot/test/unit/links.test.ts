import { fail, type HttpClient } from 'gimble/connector';
import { describe, expect, it } from 'vitest';
import { primaryCompanies } from '../../src/links.js';
import { callContext, fakeHttp } from './http.js';

const batchUrl = 'https://api.hubapi.com/crm/associations/2026-09/contacts/companies/batch/read';
const primary = { category: 'HUBSPOT_DEFINED', typeId: 1, label: 'Primary' };
const unlabeled = { category: 'HUBSPOT_DEFINED', typeId: 279, label: null };
const custom = { category: 'USER_DEFINED', typeId: 1, label: 'Billing contact' };

const linked = (from: string, to: readonly object[], after?: string) => ({
  from: { id: from },
  to,
  ...(after === undefined ? {} : { paging: { next: { after } } }),
});
const page = (...results: readonly object[]) => ({ status: 'COMPLETE', results });

describe('primaryCompanies', () => {
  it('asks nothing when there are no contacts', async () => {
    const { http, sent } = fakeHttp([]);
    expect([await primaryCompanies(callContext(http), []), sent]).toEqual([{ ok: true, value: new Map() }, []]);
  });

  it('reads the company associations of every contact in one batch request', async () => {
    const { http, sent } = fakeHttp([page()]);
    await primaryCompanies(callContext(http), ['31', '32']);
    expect(sent).toEqual([
      {
        method: 'POST',
        url: batchUrl,
        operation: 'contact.associations',
        retrySafe: true,
        auth: 'grant',
        body: { kind: 'json', value: { inputs: [{ id: '31' }, { id: '32' }] } },
      },
    ]);
  });

  it('takes the company HubSpot marks as primary, not an unlabeled or custom labeled one', async () => {
    const results = page(
      linked('31', [
        { toObjectId: '5', associationTypes: [unlabeled, custom] },
        { toObjectId: '6', associationTypes: [primary, unlabeled] },
      ]),
      linked('32', [{ toObjectId: '7', associationTypes: [unlabeled] }]),
    );
    const { http } = fakeHttp([results]);
    expect(await primaryCompanies(callContext(http), ['31', '32'])).toEqual({
      ok: true,
      value: new Map([['31', { companyId: '6' }]]),
    });
  });

  it('reads an id given as a number as text', async () => {
    const { http } = fakeHttp([page({ from: { id: 31 }, to: [{ toObjectId: 6, associationTypes: [primary] }] })]);
    expect(await primaryCompanies(callContext(http), ['31'])).toEqual({
      ok: true,
      value: new Map([['31', { companyId: '6' }]]),
    });
  });

  it('reads further pages only for contacts whose primary company has not been found', async () => {
    const first = page(
      linked('31', [{ toObjectId: '5', associationTypes: [unlabeled] }], 'p2'),
      linked('32', [{ toObjectId: '7', associationTypes: [primary] }], 'q2'),
    );
    const second = page(linked('31', [{ toObjectId: '6', associationTypes: [primary] }]));
    const { http, sent } = fakeHttp([first, second]);
    const got = await primaryCompanies(callContext(http), ['31', '32']);
    expect(sent[1]?.body).toEqual({ kind: 'json', value: { inputs: [{ id: '31', after: 'p2' }] } });
    expect(got).toEqual({
      ok: true,
      value: new Map([
        ['32', { companyId: '7' }],
        ['31', { companyId: '6' }],
      ]),
    });
  });

  it('keeps the results of a partly failed batch and leaves the failed contacts without a company', async () => {
    const body = {
      ...page(linked('31', [{ toObjectId: '6', associationTypes: [primary] }])),
      numErrors: 1,
      errors: [{ status: 'error', category: 'OBJECT_NOT_FOUND', message: 'not found', context: { fromIds: ['32'] } }],
    };
    const { http } = fakeHttp([body]);
    expect(await primaryCompanies(callContext(http), ['31', '32'])).toEqual({
      ok: true,
      value: new Map([['31', { companyId: '6' }]]),
    });
  });

  it('returns a refusal as it is', async () => {
    const refused = fail('permission_denied', 'No access.');
    const http: HttpClient = { json: async () => refused, text: async () => refused };
    expect(await primaryCompanies(callContext(http), ['31'])).toEqual(refused);
  });
});
