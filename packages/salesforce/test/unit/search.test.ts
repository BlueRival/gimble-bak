import { SearchQuery } from '@gimble/server';
import { describe, expect, it } from 'vitest';
import { contacts } from '../../src/contact.js';
import { deals } from '../../src/deal.js';
import { leads } from '../../src/lead.js';
import { users } from '../../src/user.js';
import { callContext, fakeHttp } from './http.js';

const next = '/services/data/v67.0/query/01g000000000001AAA-2000';
const rows = (...records: object[]) => ({ totalSize: records.length, done: false, nextRecordsUrl: next, records });
const email = { field: 'email', value: " O'Neil@Example.com " };
const quoted = "Email = 'o\\'neil@example.com'";
const person = { IsActive: true, IsConverted: false, LastName: 'O', Name: 'O', Company: 'Example Co' };
const at = (id: string, Email: string) => ({ ...person, Id: id, Email });
const deal = (id: string, Name: string) => ({ Id: id, Name, StageName: 'New', IsClosed: false, IsWon: false });

type Search = NonNullable<(typeof contacts | typeof leads | typeof deals | typeof users)['search']>;
const run = async (search: Search | undefined, query: object, bodies: readonly object[] = []) => {
  const { http, sent } = fakeHttp(bodies);
  const got = await search?.(callContext(http), SearchQuery.parse(query));
  return { got, sent };
};
const idsOf = (got: Awaited<ReturnType<typeof run>>['got']) =>
  got?.ok === true ? [got.value.items.map(({ id }) => id), got.value.nextCursor] : got;

describe('searches of people by email', () => {
  it.each([
    { name: 'contact', search: contacts.search, prefix: '003', from: 'Contact WHERE ' },
    { name: 'lead', search: leads.search, prefix: '00Q', from: 'Lead WHERE ' },
    { name: 'user', search: users.search, prefix: '005', from: 'User WHERE IsActive = true AND ' },
  ] as const)('finds a $name with exactly this address, in any case', async ({ name, search, prefix, from }) => {
    const [first, second] = [`${prefix}000000000001AAA`, `${prefix}000000000002AAA`];
    const found = rows(at(first, "O'NEIL@example.com"), at(second, 'neil@example.com'));
    const { got, sent } = await run(search, email, [found]);
    expect(sent[0]?.operation).toBe(`${name}.search`);
    expect(sent[0]?.query?.['q']).toContain(` FROM ${from}${quoted} ORDER BY Id`);
    expect(idsOf(got)).toEqual([[first], next]);
  });
});

it('leaves out a user without an address', async () => {
  const { Email: _, ...nobody } = at('005000000000001AAA', '');
  expect(idsOf((await run(users.search, email, [rows(nobody)])).got)).toEqual([[], next]);
});

describe('the search of deals by name', () => {
  it('keeps only the exact name', async () => {
    const found = rows(deal('006000000000001AAA', 'Renewal'), deal('006000000000002AAA', 'RENEWAL'));
    const { got, sent } = await run(deals.search, { field: 'name', value: ' Renewal ' }, [found]);
    expect(sent[0]?.query?.['q']).toContain(" FROM Opportunity WHERE Name = 'Renewal' ORDER BY Id");
    expect(idsOf(got)).toEqual([['006000000000001AAA'], next]);
  });
});

describe('every search', () => {
  const searches = [
    [contacts.search, 'email'],
    [leads.search, 'email'],
    [users.search, 'email'],
    [deals.search, 'name'],
  ] as const;

  it('reads on from a cursor, and gives the error of a failed query', async () => {
    for (const [search, field] of searches) {
      const { got, sent } = await run(search, { field, value: 'x@example.com', cursor: next }, [{}]);
      expect(sent[0]?.url).toContain(next);
      expect(got).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
    }
  });

  it('refuses a field it does not search, and asks nothing', async () => {
    for (const [search] of searches) {
      const { got, sent } = await run(search, { field: 'domain', value: 'example.com' });
      expect([got?.ok === false && got.error.code, sent]).toEqual(['unsupported', []]);
    }
  });
});
