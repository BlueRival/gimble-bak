import { describe, expect, it } from 'vitest';
import { RemoteId } from '@gimble/server';
import { users } from '../../src/user.js';
import { callContext, fakeHttp } from './http.js';

const person = (id: number, active: boolean) => ({
  id,
  name: `Person ${id}`,
  email: `p${id}@example.com`,
  created: '2018-11-13 09:16:26',
  modified: '2019-11-21 08:45:56',
  active_flag: active,
  timezone_name: 'Europe/Berlin',
  is_deleted: false,
});
const list = (query: object = {}) => {
  const { http, sent } = fakeHttp([{ success: true, data: [person(1, true), person(2, false)] }]);
  return { sent, got: users.list?.(callContext(http), { ...query }) };
};

describe('users', () => {
  it('maps a user, with the v1 times read as UTC', async () => {
    const { got } = list();
    expect((await got)?.ok && (await got)).toMatchObject({
      value: {
        items: [
          {
            id: '1',
            name: 'Person 1',
            email: 'p1@example.com',
            status: 'active',
            timeZone: 'Europe/Berlin',
            createdAt: '2018-11-13T09:16:26.000Z',
            updatedAt: '2019-11-21T08:45:56.000Z',
            customFields: {},
          },
        ],
      },
    });
  });

  it('lists every user in one page from the shared host, and leaves out inactive users unless asked', async () => {
    const { sent, got } = list();
    expect(sent[0]?.url).toBe('https://api.pipedrive.com/api/v1/users');
    const page = await got;
    expect(page?.ok && page.value.items.map(({ id }) => id)).toEqual(['1']);
    expect(page?.ok && page.value.nextCursor).toBeUndefined();
    const all = await list({ includeArchived: true }).got;
    expect(all?.ok && all.value.items.map(({ status }) => status)).toEqual(['active', 'archived']);
  });

  it('reads one user, and an inactive one as archived', async () => {
    const { http, sent } = fakeHttp([{ success: true, data: person(2, false) }]);
    const got = await users.get?.(callContext(http), RemoteId.parse('2'), {});
    expect(sent[0]?.url).toBe('https://api.pipedrive.com/api/v1/users/2');
    expect(got?.ok && got.value.status).toBe('archived');
  });

  it('answers not found for an id that is not a number, without a call', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await users.get?.(callContext(http), RemoteId.parse('abc'), {});
    expect(got?.ok === false && got.error.code).toBe('not_found');
    expect(sent).toEqual([]);
  });

  it('names a user without a name by the email, then by the id', async () => {
    const nameless = { ...person(3, true), name: ' ' };
    const { http } = fakeHttp([{ success: true, data: [nameless, { ...nameless, id: 4, email: null }] }]);
    const got = await users.list?.(callContext(http), {});
    expect(got?.ok && got.value.items.map(({ name }) => name)).toEqual(['p3@example.com', '4']);
  });
});
