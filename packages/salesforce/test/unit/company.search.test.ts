import { FieldDefinition, RemoteId, SearchQuery } from '@gimble/server';
import { type FieldCache, TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { companies } from '../../src/company.js';
import { callContext, fakeHttp, instanceUrl } from './http.js';

const define = (key: string, unifiedField: string) =>
  FieldDefinition.parse({
    objectType: 'company',
    key,
    label: key,
    type: 'text',
    custom: false,
    required: false,
    readOnly: false,
    unifiedField,
  });
const cache: FieldCache = {
  definitions: async () => ({
    ok: true,
    value: [define('Id', 'id'), define('Name', 'name'), define('Website', 'website')],
  }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({}) }),
};
const ids = ['001000000000001AAA', '001000000000002AAA', '001000000000003AAA'].map((id) => RemoteId.parse(id));
const account = (index: number, Name: string, Website: string | null = null) => ({ Id: ids[index], Name, Website });
const rows = (...records: object[]) => ({ totalSize: records.length, done: true, records });
const select = 'SELECT Id, Name, Website FROM Account';
const search = async (bodies: object[], query: object) => {
  const { http, sent } = fakeHttp(bodies);
  const got = await companies.search?.(callContext(http, cache), SearchQuery.parse(query));
  return { got, sent };
};
/** The ids and domains of the companies a search gave. */
const hits = (got: Awaited<ReturnType<typeof search>>['got']) =>
  got?.ok === true ? got.value.items.map(({ id, domain }) => ({ id, domain })) : got;

describe('companies.search', () => {
  it('finds companies by name with SOQL equality, and keeps only the exact names', async () => {
    const found = rows(account(0, 'Example Ltd'), account(1, 'EXAMPLE LTD'), account(2, ' Example Ltd '));
    const { got, sent } = await search([found], { field: 'name', value: ' Example Ltd ' });
    expect(sent[0]).toMatchObject({
      method: 'GET',
      url: `${instanceUrl}/services/data/v67.0/query`,
      query: { q: `${select} WHERE Name = 'Example Ltd' ORDER BY Id` },
      operation: 'company.search',
      retrySafe: true,
    });
    expect(hits(got)).toEqual([
      { id: ids[0], domain: undefined },
      { id: ids[2], domain: undefined },
    ]);
  });

  it('quotes a name, so a quote in it stays part of the value', async () => {
    const { sent } = await search([rows()], { field: 'name', value: `O'Brien \\ Sons` });
    expect(sent[0]?.query).toEqual({ q: `${select} WHERE Name = 'O\\'Brien \\\\ Sons' ORDER BY Id` });
  });

  it('finds companies by domain in their website, and keeps only the same domain', async () => {
    const found = rows(
      account(0, 'A', 'https://www.Example.com/about'),
      account(1, 'B', 'shop.example.com'),
      account(2, 'C', 'example.com.au'),
    );
    const { got, sent } = await search([found], { field: 'domain', value: 'http://www.example.COM/' });
    expect(sent[0]?.query).toEqual({ q: `${select} WHERE Website LIKE '%example.com%' ORDER BY Id` });
    expect(hits(got)).toEqual([{ id: ids[0], domain: 'example.com' }]);
  });

  it('matches the wildcards of a domain as themselves', async () => {
    const { sent } = await search([rows()], { field: 'domain', value: 'my_site.com' });
    expect(sent[0]?.query).toEqual({ q: `${select} WHERE Website LIKE '%my\\_site.com%' ORDER BY Id` });
  });

  it('gives the next records URL as the cursor, and reads the page a cursor names', async () => {
    const next = '/services/data/v67.0/query/01g000000000001AAA-2000';
    const first = await search([{ ...rows(account(0, 'Example Ltd')), done: false, nextRecordsUrl: next }], {
      field: 'name',
      value: 'Example Ltd',
    });
    expect(first.got).toMatchObject({ ok: true, value: { nextCursor: next } });
    const second = await search([rows()], { field: 'name', value: 'Example Ltd', cursor: next });
    expect(second.sent[0]).toMatchObject({ url: `${instanceUrl}${next}`, operation: 'company.search' });
    expect(second.got).toEqual({ ok: true, value: { items: [] } });
  });

  it('gives the error of a failed query', async () => {
    const { got } = await search([{}], { field: 'name', value: 'Example Ltd' });
    expect(got).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
  });

  it('searches no field other than name and domain', async () => {
    const { got, sent } = await search([], { field: 'email', value: 'a@example.com' });
    expect(got).toMatchObject({ ok: false, error: { code: 'unsupported' } });
    expect(sent).toHaveLength(0);
  });
});
