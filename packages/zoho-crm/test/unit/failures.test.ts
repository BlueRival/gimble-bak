import { DealCreate, type JsonObject, MeetingUpdate, NoteCreate, RemoteId, TaskUpdate } from '@gimble/server';
import { type CallContext, fail, type Outcome } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { companies } from '../../src/company.js';
import { deals } from '../../src/deal.js';
import { meetings } from '../../src/meeting.js';
import { notes } from '../../src/note.js';
import { pipelines } from '../../src/pipeline.js';
import { tasks } from '../../src/task.js';
import { callContext, fakeHttp } from './http.js';

const id = RemoteId.parse('3652397000000649013');
const parent = [{ objectType: 'company', id: '3652397000000649014' }];
const row = { id, Event_Title: 'Demo', Start_DateTime: '2026-03-05T09:00:00Z', End_DateTime: '2026-03-05T10:00:00Z' };
const stages = { fields: [{ api_name: 'Stage', pick_list_values: [] }] };
interface Ended {
  readonly ok: boolean;
  readonly error?: { readonly code: string; readonly issues?: readonly { readonly path: string }[] };
}
const codeOf = (got: Ended | undefined) => (got?.ok === true ? 'ok' : got?.error?.code);

type Call = (ctx: CallContext) => Promise<Outcome<object | undefined>> | undefined;
/** Each call with the answers before the one that cannot be read. */
const calls: readonly (readonly [string, readonly object[], Call])[] = [
  ['the attendees of a page of meetings', [{ data: [row], info: {} }], (ctx) => meetings.list(ctx, {})],
  ['the times a changed meeting has', [], (ctx) => meetings.update(ctx, id, edit({ endAt: '2026-03-05T11:00:00Z' }))],
  ['the status of a task to open', [], (ctx) => tasks.update(ctx, id, { changes: reopened, options: {} })],
  ['a new note', [], (ctx) => notes.create(ctx, NoteCreate.parse({ body: 'x', links: parent }))],
  ['the layouts of the pipelines', [stages], (ctx) => pipelines.list?.(ctx, {})],
  ['the stages of a new deal', [], (ctx) => deals.create(ctx, DealCreate.parse({ name: 'First order' }))],
];

const reopened = TaskUpdate.parse({ done: false });
const edit = (changes: JsonObject) => ({ changes: MeetingUpdate.parse(changes), options: {} });

describe('an answer that cannot be read', () => {
  it.each(calls)('fails the call, which sends nothing more: %s', async (_name, before, call) => {
    const { http, sent } = fakeHttp([...before, []]);
    expect(codeOf(await call(callContext(http)))).toBe('response_invalid');
    expect(sent).toHaveLength(before.length + 1);
  });

  it('is told apart from a delete that is refused', async () => {
    const ctx = callContext({ ...fakeHttp([]).http, text: async () => fail('permission_denied', 'No.') });
    const got = [await companies.delete?.(ctx, id, {}), await notes.delete(ctx, id), await tasks.delete(ctx, id)];
    expect(got.map(codeOf)).toEqual(got.map(() => 'permission_denied'));
  });
});

describe('a meeting', () => {
  it('is not changed when it would end before it starts', async () => {
    const { http, sent } = fakeHttp([{ data: [row] }]);
    const got: Ended = await meetings.update(callContext(http), id, edit({ endAt: '2026-03-05T08:00:00Z' }));
    expect(got.error?.issues?.[0]?.path).toBe('endAt');
    expect(sent).toHaveLength(1);
  });

  it('has no attendees when the CRM lists none for it', async () => {
    const got = await meetings.list(callContext(fakeHttp([{ data: [row], info: {} }, null]).http), {});
    expect(got).toMatchObject({ ok: true, value: { items: [{ id, attendees: [] }] } });
  });
});
