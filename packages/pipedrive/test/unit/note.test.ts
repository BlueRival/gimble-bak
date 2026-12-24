import { describe, expect, it } from 'vitest';
import { Instant, RemoteId } from '@gimble/server';
import type { HttpClient } from '@gimble/server/connector';
import { noteSent } from '../../src/map/note.js';
import { notes } from '../../src/note.js';
import { callContext, fakeHttp } from './http.js';

const note = (id: number, more: object = {}) => ({
  id,
  active_flag: true,
  add_time: '2026-01-02 03:04:05',
  update_time: '2026-02-03 04:05:06',
  content: '<p>Asked about the <b>renewal</b></p>',
  deal_id: 701,
  lead_id: null,
  org_id: 512,
  person_id: 601,
  project_id: null,
  task_id: null,
  user_id: 77,
  ...more,
});
const page = (data: object[], pagination: object = {}) => ({
  success: true,
  data,
  additional_data: { pagination: { start: 0, limit: 100, more_items_in_collection: false, ...pagination } },
});
const run = (bodies: readonly object[]) => {
  const { http, sent } = fakeHttp(bodies);
  return { ctx: callContext(http), sent };
};
const id = (value: string) => RemoteId.parse(value);

describe('notes: reading', () => {
  it('maps a note, with the content as HTML, the author as owner and the v1 times read as UTC', async () => {
    const { ctx } = run([{ success: true, data: note(901, { lead_id: 'adf21080-0e10-11eb-879b-05d71fb426ec' }) }]);
    expect(await notes.get?.(ctx, id('901'), {})).toEqual({
      ok: true,
      value: {
        id: '901',
        createdAt: '2026-01-02T03:04:05.000Z',
        updatedAt: '2026-02-03T04:05:06.000Z',
        customFields: {},
        bodyHtml: '<p>Asked about the <b>renewal</b></p>',
        ownerId: '77',
        links: [
          { objectType: 'contact', id: '601' },
          { objectType: 'company', id: '512' },
          { objectType: 'deal', id: '701' },
          { objectType: 'lead', id: 'adf21080-0e10-11eb-879b-05d71fb426ec' },
        ],
      },
    });
  });

  it('lists from the first record in id order, and gives the next start as the cursor while more remain', async () => {
    const { ctx, sent } = run([page([note(901)], { more_items_in_collection: true, next_start: 1 })]);
    const got = await notes.list?.(ctx, { pageSize: 1 });
    expect(sent[0]).toMatchObject({ method: 'GET', url: 'https://api.pipedrive.com/api/v1/notes' });
    expect(sent[0]?.query).toEqual({ start: '0', limit: '1', sort: 'id ASC' });
    expect(got?.ok && got.value.nextCursor).toBe('1');
  });

  it('lists from the cursor, and gives no cursor on the last page', async () => {
    const { ctx, sent } = run([page([note(902)], { next_start: 2 })]);
    const got = await notes.list?.(ctx, { cursor: '1' });
    expect(sent[0]?.query).toEqual({ start: '1', limit: '100', sort: 'id ASC' });
    expect(got?.ok && got.value.nextCursor).toBeUndefined();
  });

  it('lists changes oldest first from the start of the second, and drops those changed before it', async () => {
    const early = note(903, { update_time: '2026-02-03 04:05:06' });
    const late = note(904, { update_time: '2026-02-03 04:05:07' });
    const { ctx, sent } = run([page([early, late])]);
    const got = await notes.list?.(ctx, { modifiedSince: Instant.parse('2026-02-03T04:05:06.500Z') });
    expect(sent[0]?.query).toEqual({
      start: '0',
      limit: '100',
      sort: 'update_time ASC',
      updated_since: '2026-02-03T04:05:06Z',
    });
    expect(got?.ok && got.value.items.map((item) => item.id)).toEqual(['904']);
  });

  it('leaves deleted notes out of a list and an empty list in for no data', async () => {
    const { ctx } = run([page([note(905, { active_flag: false }), note(906)]), { success: true, data: null }]);
    const got = await notes.list?.(ctx, {});
    expect(got?.ok && got.value.items.map((item) => item.id)).toEqual(['906']);
    const none = await notes.list?.(ctx, {});
    expect(none?.ok && none.value.items).toEqual([]);
  });

  it('refuses a cursor it did not give, without a call', async () => {
    const { ctx, sent } = run([]);
    expect(await notes.list?.(ctx, { cursor: 'abc' })).toMatchObject({
      ok: false,
      error: { code: 'validation_failed' },
    });
    expect(sent).toEqual([]);
  });

  it('gives not_found for an id that is not a Pipedrive id, without a call, and for a deleted note', async () => {
    const { ctx, sent } = run([{ success: true, data: note(907, { active_flag: false }) }]);
    expect(await notes.get?.(ctx, id('abc'), {})).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(sent).toEqual([]);
    expect(await notes.get?.(ctx, id('907'), {})).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(sent[0]?.url).toBe('https://api.pipedrive.com/api/v1/notes/907');
  });

  it('reads a note with no content, author or links as one with none', async () => {
    const bare = note(908, { content: '', user_id: null, deal_id: null, org_id: null, person_id: null });
    const { ctx } = run([{ success: true, data: bare }]);
    const got = await notes.get?.(ctx, id('908'), {});
    expect(got?.ok && got.value).toEqual({
      id: '908',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-02-03T04:05:06.000Z',
      customFields: {},
      links: [],
    });
  });
});

describe('notes: writing', () => {
  it('creates a note with its content, author and links, and reads back what Pipedrive returns', async () => {
    const { ctx, sent } = run([{ success: true, data: note(909) }]);
    const got = await notes.create?.(ctx, {
      bodyHtml: '<p>Hi</p>',
      ownerId: id('77'),
      links: [
        { objectType: 'contact', id: id('601') },
        { objectType: 'company', id: id('512') },
        { objectType: 'deal', id: id('701') },
        { objectType: 'lead', id: id('adf21080-0e10-11eb-879b-05d71fb426ec') },
      ],
    });
    expect(sent[0]).toMatchObject({ method: 'POST', url: 'https://api.pipedrive.com/api/v1/notes', retrySafe: false });
    expect(sent[0]?.body).toEqual({
      kind: 'json',
      value: {
        content: '<p>Hi</p>',
        user_id: 77,
        person_id: 601,
        org_id: 512,
        deal_id: 701,
        lead_id: 'adf21080-0e10-11eb-879b-05d71fb426ec',
      },
    });
    expect(got?.ok && got.value.id).toBe('909');
  });

  it('refuses a link or an owner that is not a Pipedrive id, without a call', async () => {
    const { ctx, sent } = run([]);
    const badLink = await notes.create?.(ctx, { bodyHtml: 'x', links: [{ objectType: 'deal', id: id('d-1') }] });
    expect(badLink).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'links.0' }] } });
    const badOwner = await notes.create?.(ctx, {
      bodyHtml: 'x',
      ownerId: id('u-1'),
      links: [{ objectType: 'deal', id: id('701') }],
    });
    expect(badOwner).toMatchObject({ ok: false, error: { issues: [{ path: 'ownerId' }] } });
    expect(sent).toEqual([]);
  });

  it('updates only the fields given, with PUT', async () => {
    const { ctx, sent } = run([{ success: true, data: note(910) }]);
    const got = await notes.update?.(ctx, id('910'), { changes: { bodyHtml: '<p>New</p>' }, options: {} });
    expect(sent[0]).toMatchObject({ method: 'PUT', url: 'https://api.pipedrive.com/api/v1/notes/910' });
    expect(sent[0]?.body).toEqual({ kind: 'json', value: { content: '<p>New</p>' } });
    expect(got?.ok && got.value.id).toBe('910');
  });

  it('gives not_found for an update or delete of an id that is not a Pipedrive id, without a call', async () => {
    const { ctx, sent } = run([]);
    const update = await notes.update?.(ctx, id('abc'), { changes: { bodyHtml: 'x' }, options: {} });
    expect(update).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(await notes.delete?.(ctx, id('abc'), {})).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(sent).toEqual([]);
  });

  it('deletes a note', async () => {
    const { ctx, sent } = run([{ success: true, data: true }]);
    expect(await notes.delete?.(ctx, id('911'), {})).toEqual({ ok: true, value: undefined });
    expect(sent[0]).toMatchObject({ method: 'DELETE', url: 'https://api.pipedrive.com/api/v1/notes/911' });
  });
});

describe('note failures', () => {
  const down = { ok: false, error: { code: 'unavailable', message: 'down', retryable: true } } as const;
  const ctx = callContext({ json: async () => down, text: async () => down } satisfies HttpClient);

  it('passes on a failed call from every operation', async () => {
    expect(await notes.list?.(ctx, {})).toEqual(down);
    expect(await notes.get?.(ctx, id('901'), {})).toEqual(down);
    expect(
      await notes.create?.(ctx, { bodyHtml: '<p>Hi</p>', links: [{ objectType: 'deal', id: id('701') }] }),
    ).toEqual(down);
    expect(await notes.update?.(ctx, id('901'), { changes: { bodyHtml: '<p>New</p>' }, options: {} })).toEqual(down);
    expect(await notes.delete?.(ctx, id('901'), {})).toEqual(down);
  });

  it('refuses a link to a kind of record a note cannot take', () => {
    const sent = noteSent({ bodyHtml: '<p>Hi</p>', links: [{ objectType: 'user', id: id('77') }] });
    expect(sent).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'links.0' }] } });
  });
});
