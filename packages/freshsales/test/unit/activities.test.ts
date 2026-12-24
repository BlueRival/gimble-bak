import { type JsonObject, MeetingCreate, MeetingUpdate, NoteCreate, TaskCreate } from '@gimble/server';
import { describe, expect, it } from 'vitest';
import { meetings } from '../../src/meeting.js';
import { notes } from '../../src/note.js';
import { pipelines } from '../../src/pipeline.js';
import { tasks } from '../../src/task.js';
import { at, bodyOf, codeOf, id, pathOf, run } from './helpers.js';

describe('pipelines', () => {
  const answers = (last: string) => [
    {
      deal_pipelines: [
        { id: 1, name: 'Sales' },
        { id: 2, name: 'Partners' },
      ],
    },
    {
      deal_stages: [
        { id: 21, name: 'New', deal_pipeline_id: 2 },
        { id: 22, name: 'Won', deal_pipeline_id: 2 },
      ],
    },
    {
      deal_stages: [
        { id: 11, name: 'New', deal_pipeline_id: 1 },
        { id: 12, name: last, deal_pipeline_id: 1 },
      ],
    },
    {
      fields: [
        {
          name: 'deal_stage_id',
          label: 'Stage',
          type: 'dropdown',
          default: true,
          choices: [{ id: 12, value: last, choice_type: 4 }],
        },
      ],
    },
  ];

  it('have the stages of each, and the default one is the one whose stages the CRM gives unasked', async () => {
    const { ctx } = run(answers('Lost'));
    expect(await pipelines.list(ctx)).toMatchObject({
      ok: true,
      value: {
        items: [
          {
            id: '1',
            isDefault: false,
            stages: [
              { id: '11', outcome: 'open' },
              { id: '12', outcome: 'lost' },
            ],
          },
          {
            id: '2',
            isDefault: true,
            stages: [
              { id: '21', outcome: 'open' },
              { id: '22', outcome: 'won' },
            ],
          },
        ],
      },
    });
  });

  it('are not guessed when a closed stage is named neither won nor lost', async () => {
    const { ctx } = run(answers('Finished'));
    expect(codeOf(await pipelines.list(ctx))).toBe('response_invalid');
  });
});

describe('tasks', () => {
  const task = (n: number, more: JsonObject = {}): JsonObject => ({
    id: n,
    title: 'Follow up',
    status: 0,
    due_date: '2026-02-03T08:00:00+05:30',
    targetable: { type: 'sales_account', id: 10 },
    ...more,
  });

  it('list the open ones, then the completed ones', async () => {
    const { ctx, sent } = run([
      { tasks: [task(1)], meta: { total: 1 } },
      { tasks: [task(2, { status: 1 })], meta: { total: 1 } },
    ]);
    const first = await tasks.list(ctx, {});
    expect(first).toMatchObject({
      ok: true,
      value: {
        items: [{ done: false, due: { at: '2026-02-03T02:30:00.000Z' }, links: [{ objectType: 'company', id: '10' }] }],
        nextCursor: 'completed:1',
      },
    });
    const second = await tasks.list(ctx, { cursor: 'completed:1' });
    expect(second).toMatchObject({ ok: true, value: { items: [{ done: true }] } });
    expect(second.ok && second.value).not.toHaveProperty('nextCursor');
    expect(sent.map(({ query }) => query?.['filter'])).toEqual(['open', 'completed']);
  });

  it('take one link', async () => {
    const { ctx } = run([]);
    const links = [
      { objectType: 'contact', id: '1' },
      { objectType: 'deal', id: '2' },
    ];
    const due = { kind: 'instant', at: at(3) };
    const got = await tasks.create(ctx, TaskCreate.parse({ subject: 'x', due, done: false, ownerId: '1', links }));
    expect(pathOf(got)).toBe('links.1');
  });
});

describe('meetings', () => {
  const links = [{ objectType: 'contact', id: '20' }];
  const allDay = { from_date: '2026-02-03', end_date: '2026-02-04', is_allday: true };
  const appointment = (more: JsonObject = {}): JsonObject => ({
    id: 5,
    title: 'Demo',
    from_date: '2026-02-03T08:00:00Z',
    end_date: '2026-02-03T09:00:00Z',
    targetable: null,
    appointment_attendee_ids: [],
    ...more,
  });

  it('of whole days end at the midnight after their last day', async () => {
    const { ctx } = run([{ appointment: appointment(allDay) }]);
    expect(await meetings.get(ctx, id(5), {})).toMatchObject({
      ok: true,
      value: { allDay: true, startAt: '2026-02-03T00:00:00.000Z', endAt: '2026-02-05T00:00:00.000Z' },
    });
  });

  it('of whole days are sent with their first and last day', async () => {
    const { ctx, sent } = run([{ appointment: { id: 5 } }, { appointment: appointment() }]);
    const times = { startAt: '2026-02-03T00:00:00Z', endAt: '2026-02-05T00:00:00Z', allDay: true };
    await meetings.create(ctx, MeetingCreate.parse({ subject: 'Fair', ...times, attendees: [], links }));
    expect(bodyOf(sent[0])).toMatchObject({ appointment: allDay });
  });

  it('take the time a change leaves out from the meeting as it is', async () => {
    const { ctx, sent } = run([{ appointment: appointment() }, {}, { appointment: appointment() }]);
    const changes = MeetingUpdate.parse({ startAt: '2026-02-03T08:30:00.000Z' });
    await meetings.update(ctx, id(5), { changes, options: {} });
    expect(bodyOf(sent[1])).toEqual({
      appointment: { from_date: '2026-02-03T08:30:00Z', end_date: '2026-02-03T09:00:00Z', is_allday: false },
    });
  });

  it('refuse an end before the start, and an attendee who is no record', async () => {
    const { ctx } = run([]);
    const given = { subject: 'Demo', startAt: at(3), endAt: at(2), allDay: false, attendees: [], links };
    expect(pathOf(await meetings.create(ctx, MeetingCreate.parse(given)))).toBe('endAt');
    const invited = { ...given, endAt: at(4), attendees: [{ email: 'ada@example.test' }] };
    expect(pathOf(await meetings.create(ctx, MeetingCreate.parse(invited)))).toBe('attendees.0');
  });
});

describe('notes', () => {
  it('link to the record they are written on', async () => {
    const { ctx, sent } = run([{ note: { id: 3, description: 'Hello' } }]);
    const got = await notes.create(
      ctx,
      NoteCreate.parse({ body: 'Hello', links: [{ objectType: 'company', id: '10' }] }),
    );
    expect(bodyOf(sent[0])).toEqual({
      note: { description: 'Hello', targetable_type: 'SalesAccount', targetable_id: 10 },
    });
    expect(got).toMatchObject({ ok: true, value: { id: '3', body: 'Hello' } });
  });
});
