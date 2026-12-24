import { fail, type HttpClient } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { linkedRecords, primaryCompanies } from '../../src/links.js';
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

describe('linkedRecords', () => {
  const source = {
    object: '0-46',
    operation: 'note.associations',
    refusal: 'No.',
    targets: [
      { objectType: 'contact', object: '0-1', typeId: 202 },
      { objectType: 'company', object: '0-2', typeId: 190 },
    ],
  } as const;
  const url = (to: string) => `https://api.hubapi.com/crm/associations/2026-09/0-46/${to}/batch/read`;
  const to = (id: string) => ({ toObjectId: id, associationTypes: [unlabeled] });

  it('asks nothing when there are no records', async () => {
    const { http, sent } = fakeHttp([]);
    expect([await linkedRecords(callContext(http), source, []), sent]).toEqual([{ ok: true, value: new Map() }, []]);
  });

  it('reads the associations to each target object in one batch request', async () => {
    const { http, sent } = fakeHttp([page(), page()]);
    await linkedRecords(callContext(http), source, ['41', '42']);
    expect(sent.map(({ url: sentTo, operation, body }) => [sentTo, operation, body])).toEqual([
      [url('0-1'), 'note.associations', { kind: 'json', value: { inputs: [{ id: '41' }, { id: '42' }] } }],
      [url('0-2'), 'note.associations', { kind: 'json', value: { inputs: [{ id: '41' }, { id: '42' }] } }],
    ]);
  });

  it('links each record to every record it is associated with, of every target object', async () => {
    const contacts = page(linked('41', [to('31'), to('32')]));
    const companies = page(linked('41', [to('6')]), linked('42', [to('7')]));
    const { http } = fakeHttp([contacts, companies]);
    expect(await linkedRecords(callContext(http), source, ['41', '42', '43'])).toEqual({
      ok: true,
      value: new Map([
        [
          '41',
          [
            { objectType: 'contact', id: '31' },
            { objectType: 'contact', id: '32' },
            { objectType: 'company', id: '6' },
          ],
        ],
        ['42', [{ objectType: 'company', id: '7' }]],
      ]),
    });
  });

  it('reads every further page of a record', async () => {
    const first = page(linked('41', [to('31')], 'p2'));
    const second = page(linked('41', [to('32')], 'p3'));
    const third = page(linked('41', [to('33')]));
    const { http, sent } = fakeHttp([first, second, third, page()]);
    const got = await linkedRecords(callContext(http), source, ['41']);
    expect(sent.map(({ body }) => body)).toEqual([
      { kind: 'json', value: { inputs: [{ id: '41' }] } },
      { kind: 'json', value: { inputs: [{ id: '41', after: 'p2' }] } },
      { kind: 'json', value: { inputs: [{ id: '41', after: 'p3' }] } },
      { kind: 'json', value: { inputs: [{ id: '41' }] } },
    ]);
    expect(got).toEqual({
      ok: true,
      value: new Map([['41', ['31', '32', '33'].map((id) => ({ objectType: 'contact', id }))]]),
    });
  });

  it('returns a refusal as it is', async () => {
    const refused = fail('permission_denied', 'No access.');
    const http: HttpClient = { json: async () => refused, text: async () => refused };
    expect(await linkedRecords(callContext(http), source, ['41'])).toEqual(refused);
  });

  it('leaves out the links to an object the account may not have, when the CRM does not let it read them', async () => {
    const { http } = fakeHttp([page(linked('41', [to('31')]))]);
    const denied: HttpClient = {
      ...http,
      json: async (request, schema, classifier) =>
        request.url === url('0-136') ? fail('permission_denied', 'No.') : http.json(request, schema, classifier),
    };
    const targets = [
      { objectType: 'contact', object: '0-1', typeId: 202 },
      { objectType: 'lead', object: '0-136', typeId: 855, optional: true },
    ] as const;
    expect(await linkedRecords(callContext(denied), { ...source, targets }, ['41'])).toEqual({
      ok: true,
      value: new Map([['41', [{ objectType: 'contact', id: '31' }]]]),
    });
  });

  it('returns a failure to read the links to such an object that is not about permission', async () => {
    const down = fail('unavailable', 'Down.', { retryable: true });
    const http: HttpClient = { json: async () => down, text: async () => down };
    const targets = [{ objectType: 'lead', object: '0-136', typeId: 855, optional: true }] as const;
    expect(await linkedRecords(callContext(http), { ...source, targets }, ['41'])).toEqual(down);
  });
});
