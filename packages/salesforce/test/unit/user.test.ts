import { describe, expect, it } from 'vitest';
import { Instant, RemoteId } from '@gimble/server';
import { users } from '../../src/user.js';
import { callContext, fakeHttp, instanceUrl } from './http.js';

const columns = 'Id, Name, FirstName, LastName, Email, IsActive, TimeZoneSidKey, CreatedDate, SystemModstamp';
const person = (id: string, active: boolean) => ({
  attributes: { type: 'User', url: `/services/data/v67.0/sobjects/User/${id}` },
  Id: id,
  Name: 'Ada Example',
  FirstName: 'Ada',
  LastName: 'Example',
  Email: 'ada@example.com',
  IsActive: active,
  TimeZoneSidKey: 'Europe/Berlin',
  CreatedDate: '2013-05-08T21:20:00.000+0000',
  SystemModstamp: '2013-05-09T08:00:00.000+0200',
});
const ada = '005000000000001AAA';
const page = (more?: string) => ({
  done: more === undefined,
  totalSize: 1,
  records: [person(ada, true)],
  ...(more ? { nextRecordsUrl: more } : {}),
});
const next = '/services/data/v67.0/query/01gD0000002HU6KIAW-2000';

describe('users', () => {
  it('maps a user, with offsets with or without a colon read as instants', async () => {
    const { http } = fakeHttp([page()]);
    const got = await users.list?.(callContext(http), {});
    expect(got?.ok && got.value.items).toEqual([
      {
        id: ada,
        name: 'Ada Example',
        firstName: 'Ada',
        lastName: 'Example',
        email: 'ada@example.com',
        status: 'active',
        timeZone: 'Europe/Berlin',
        createdAt: '2013-05-08T21:20:00.000Z',
        updatedAt: '2013-05-09T06:00:00.000Z',
        customFields: {},
      },
    ]);
  });

  it('asks for active users only, unless archived users are asked for', async () => {
    const { http, sent } = fakeHttp([page(), page()]);
    await users.list?.(callContext(http), {});
    await users.list?.(callContext(http), { includeArchived: true });
    expect(sent[0]?.url).toBe(`${instanceUrl}/services/data/v67.0/query`);
    expect(sent.map((request) => request.query?.['q'])).toEqual([
      `SELECT ${columns} FROM User WHERE IsActive = true ORDER BY Id`,
      `SELECT ${columns} FROM User ORDER BY Id`,
    ]);
  });

  it('asks only for users changed since a time, in whole seconds, as SOQL takes them', async () => {
    const { http, sent } = fakeHttp([page()]);
    await users.list?.(callContext(http), { modifiedSince: Instant.parse('2026-01-02T03:04:05.678Z') });
    expect(sent[0]?.query?.['q']).toBe(
      `SELECT ${columns} FROM User WHERE IsActive = true AND SystemModstamp >= 2026-01-02T03:04:05Z ORDER BY Id`,
    );
  });

  it('gives the next records URL as the cursor, and reads it back with no query', async () => {
    const { http, sent } = fakeHttp([page(next), page()]);
    expect(await users.list?.(callContext(http), {})).toMatchObject({ value: { nextCursor: next } });
    const second = await users.list?.(callContext(http), { cursor: next });
    expect(sent[1]).toMatchObject({ url: `${instanceUrl}${next}` });
    expect(sent[1]?.query).toBeUndefined();
    expect(second).not.toHaveProperty('value.nextCursor');
  });

  it('refuses a cursor that is not a next records URL, without a call', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await users.list?.(callContext(http), { cursor: 'https://elsewhere.example.com/x' });
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
    expect(sent).toEqual([]);
  });

  it('uses the user name, then the email, then the id when a user has no name', async () => {
    const nameless = { ...person(ada, false), Name: null, FirstName: null, LastName: null };
    const { http } = fakeHttp([{ done: true, totalSize: 2, records: [nameless, { ...nameless, Email: null }] }]);
    const got = await users.list?.(callContext(http), { includeArchived: true });
    expect(got?.ok && got.value.items.map(({ name, status }) => [name, status])).toEqual([
      ['ada@example.com', 'archived'],
      [ada, 'archived'],
    ]);
  });

  it('reads one user by its id with the same fields', async () => {
    const { http, sent } = fakeHttp([person(ada, false)]);
    const got = await users.get?.(callContext(http), RemoteId.parse(ada), {});
    expect(sent[0]?.url).toBe(`${instanceUrl}/services/data/v67.0/sobjects/User/${ada}`);
    expect(sent[0]?.query).toEqual({ fields: columns.replaceAll(' ', '') });
    expect(got?.ok && got.value.status).toBe('archived');
  });

  it('answers not found for an id that is not a Salesforce id, without a call', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await users.get?.(callContext(http), RemoteId.parse('42/../x'), {});
    expect(got).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(sent).toEqual([]);
  });
});
