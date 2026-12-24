import {
  CallCreate,
  type FieldDefinition,
  MeetingCreate,
  MeetingUpdate,
  type ObjectType,
  RemoteId,
  TaskCreate,
  TaskUpdate,
} from '@gimble/server';
import { type FieldCache, type Outcome, TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { calls } from '../../src/call.js';
import { callUnified } from '../../src/map/call.js';
import { definitionOf } from '../../src/map/fields.js';
import { taskUnified } from '../../src/map/task.js';
import { meetings } from '../../src/meeting.js';
import { tasks } from '../../src/task.js';
import { Field } from '../../src/vendor/field.js';
import { callContext, fakeHttp } from './http.js';

const picklist = (api_name: string, values: readonly string[]) => ({
  api_name,
  field_label: api_name,
  data_type: 'picklist',
  pick_list_values: values.map((value) => ({ display_value: value, actual_value: value, type: 'used' })),
});
const definitions = new Map<ObjectType, readonly FieldDefinition[]>([
  [
    'task',
    [definitionOf('task', Field.parse(picklist('Status', ['-None-', 'Not Started', 'Completed'])), taskUnified)],
  ],
  ['call', [definitionOf('call', Field.parse(picklist('Call_Result', ['Interested'])), callUnified)]],
]);
const cache: FieldCache = {
  definitions: async (objectType) => ({ ok: true, value: definitions.get(objectType) ?? [] }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({ timeZone: 'Asia/Kolkata' }) }),
};
const id = RemoteId.parse('3652397000000649013');
const contact = { objectType: 'contact', id: '3652397000000649020' };
const company = { objectType: 'company', id: '3652397000000649001' };
const deal = { objectType: 'deal', id: '3652397000000649030' };
const lead = { objectType: 'lead', id: '3652397000000649040' };
const saved = { data: [{ details: { id } }] };
const task = {
  id,
  Subject: 'Follow up',
  Status: 'Completed',
  Priority: 'Highest',
  Due_Date: '2026-03-02',
  Closed_Time: '2026-03-01T10:00:00+01:00',
  Who_Id: { id: contact.id, name: 'Ada Example' },
  What_Id: { id: deal.id, name: 'First order' },
  $se_module: 'Deals',
};
const call = {
  id,
  Subject: 'Intro',
  Call_Type: 'Inbound',
  Call_Start_Time: '2026-03-02T10:00:00+01:00',
  Call_Duration: '00:05',
  Call_Duration_in_seconds: 300,
  Call_Result: 'Interested',
};
const meeting = {
  id,
  Event_Title: 'Demo',
  Start_DateTime: '2026-03-02T10:00:00+05:30',
  End_DateTime: '2026-03-02T11:00:00+05:30',
  All_day: false,
  Venue: 'Berlin',
  Participants: [
    { type: 'contact', participant: contact.id, name: 'Ada Example', Email: 'ada@example.test', status: 'accepted' },
    { type: 'email', participant: 'bo@example.test', Email: 'bo@example.test', status: 'not_known' },
  ],
};
const codeOf = <T>(got: Outcome<T>) => (got.ok ? 'ok' : got.error.code);

describe('tasks', () => {
  it('reads a finished task with its links', async () => {
    const { http } = fakeHttp([{ data: [task] }]);
    const got = await tasks.get(callContext(http, cache), id, {});
    expect(got).toMatchObject({
      ok: true,
      value: {
        subject: 'Follow up',
        due: { kind: 'date', date: '2026-03-02' },
        done: true,
        completedAt: '2026-03-01T09:00:00.000Z',
        priority: 'high',
        taskStatus: 'Completed',
        links: [contact, deal],
      },
    });
  });

  it('asks a list for the record each task is about, by its module', async () => {
    const row = { id, Status: 'Not Started', 'What_Id->Leads.id': lead.id, 'What_Id->Accounts.id': null };
    const { http, sent } = fakeHttp([{ data: [row] }]);
    const got = await tasks.list(callContext(http, cache), {});
    expect(JSON.stringify(sent[0]?.body)).toContain("'What_Id->Accounts.id'");
    expect(got.ok && got.value.items[0]?.links).toEqual([lead]);
  });

  it('gives a finished task the closed status, and names the module of its deal', async () => {
    const { http, sent } = fakeHttp([saved, { data: [task] }]);
    const input = TaskCreate.parse({ subject: 'Follow up', done: true, priority: 'low', links: [contact, deal] });
    await tasks.create(callContext(http, cache), input);
    expect(sent[0]?.body).toEqual({
      kind: 'json',
      value: {
        data: [
          {
            Subject: 'Follow up',
            Priority: 'Low',
            Status: 'Completed',
            Who_Id: { id: contact.id },
            What_Id: { id: deal.id },
            $se_module: 'Deals',
          },
        ],
      },
    });
  });

  it('keeps the status of an open task that stays open, and reopens a finished one', async () => {
    const open = fakeHttp([{ data: [{ ...task, Status: 'In Progress' }] }, saved, { data: [task] }]);
    const changes = TaskUpdate.parse({ done: false, subject: 'Later' });
    await tasks.update(callContext(open.http, cache), id, { changes, options: {} });
    expect(open.sent[1]?.body).toEqual({ kind: 'json', value: { data: [{ Subject: 'Later' }] } });
    const finished = fakeHttp([{ data: [task] }, saved, { data: [task] }]);
    await tasks.update(callContext(finished.http, cache), id, { changes, options: {} });
    expect(finished.sent[1]?.body).toMatchObject({ value: { data: [{ Status: 'Not Started' }] } });
  });

  it.each([
    ['a status that disagrees with done', { done: false, taskStatus: 'Completed', links: [contact] }],
    ['a company and a deal together', { done: false, links: [company, deal] }],
    [
      'a moment as the due date',
      { done: false, links: [contact], due: { kind: 'instant', at: '2026-03-02T10:00:00Z' } },
    ],
  ])('refuses %s before any request', async (_, input) => {
    const { http, sent } = fakeHttp([]);
    expect(codeOf(await tasks.create(callContext(http, cache), TaskCreate.parse(input)))).toBe('validation_failed');
    expect(sent).toEqual([]);
  });
});

describe('calls', () => {
  it('reads the length in seconds, and a missed call as inbound', async () => {
    const { http } = fakeHttp([{ data: [{ ...call, Call_Type: 'Missed' }] }]);
    const got = await calls.get(callContext(http, cache), id, {});
    expect(got).toMatchObject({
      ok: true,
      value: { direction: 'inbound', durationSeconds: 300, at: '2026-03-02T09:00:00.000Z', outcome: 'Interested' },
    });
  });

  it('sends the length as hours and minutes', async () => {
    const { http, sent } = fakeHttp([saved, { data: [call] }]);
    const at = '2026-03-02T09:00:00Z';
    const input = CallCreate.parse({ at, direction: 'outbound', durationSeconds: 3900, links: [lead] });
    await calls.create(callContext(http, cache), input);
    expect(sent[0]?.body).toMatchObject({
      value: {
        data: [
          {
            Call_Type: 'Outbound',
            Call_Start_Time: '2026-03-02T09:00:00+00:00',
            Call_Duration: '01:05',
            What_Id: { id: lead.id },
            $se_module: 'Leads',
          },
        ],
      },
    });
  });

  it('refuses a length that is not whole minutes', async () => {
    const { http } = fakeHttp([]);
    const input = CallCreate.parse({ at: '2026-03-02T09:00:00Z', durationSeconds: 90, links: [lead] });
    expect(codeOf(await calls.create(callContext(http, cache), input))).toBe('validation_failed');
  });
});

describe('meetings', () => {
  it('reads the participants, with an answer only when they gave one', async () => {
    const { http } = fakeHttp([{ data: [meeting] }]);
    const got = await meetings.get(callContext(http, cache), id, {});
    expect(got.ok && got.value.attendees).toEqual([
      { email: 'ada@example.test', name: 'Ada Example', ref: contact, response: 'accepted' },
      { email: 'bo@example.test' },
    ]);
  });

  it('reads the participants of a list with a second request, which queries do not give', async () => {
    const { Participants, ...row } = meeting;
    const { http, sent } = fakeHttp([{ data: [row] }, { data: [{ id, Participants }] }]);
    const got = await meetings.list(callContext(http, cache), {});
    expect(sent[1]).toMatchObject({
      url: 'https://www.zohoapis.eu/crm/v8/Events',
      query: { ids: id, fields: 'Participants', per_page: '200' },
    });
    expect(got.ok && got.value.items[0]?.attendees).toHaveLength(2);
  });

  it('sends an all-day meeting as days of the time zone of the account, and no invitations', async () => {
    const { http, sent } = fakeHttp([saved, { data: [meeting] }]);
    const input = MeetingCreate.parse({
      subject: 'Fair',
      startAt: '2026-03-02T00:00:00Z',
      endAt: '2026-03-04T00:00:00Z',
      allDay: true,
      links: [company],
      attendees: [{ ref: contact }, { email: 'bo@example.test' }],
    });
    await meetings.create(callContext(http, cache), input);
    expect(sent[0]?.body).toMatchObject({
      value: {
        data: [
          {
            All_day: true,
            Start_DateTime: '2026-03-02T00:00:00+05:30',
            End_DateTime: '2026-03-03T23:59:00+05:30',
            Participants: [
              { type: 'contact', participant: contact.id },
              { type: 'email', participant: 'bo@example.test' },
            ],
            $send_notification: false,
          },
        ],
      },
    });
  });

  it('reads an all-day meeting as whole days', async () => {
    const days = {
      ...meeting,
      All_day: true,
      Start_DateTime: '2026-03-02T00:00:00+05:30',
      End_DateTime: '2026-03-03T23:59:00+05:30',
    };
    const { http } = fakeHttp([{ data: [days] }]);
    const got = await meetings.get(callContext(http, cache), id, {});
    expect(got).toMatchObject({
      ok: true,
      value: { allDay: true, startAt: '2026-03-02T00:00:00.000Z', endAt: '2026-03-04T00:00:00.000Z' },
    });
  });

  it('keeps the length of a meeting that only starts at another time', async () => {
    const { http, sent } = fakeHttp([{ data: [meeting] }, saved, { data: [meeting] }]);
    const changes = MeetingUpdate.parse({ startAt: '2026-03-05T09:00:00Z' });
    await meetings.update(callContext(http, cache), id, { changes, options: {} });
    expect(sent[1]?.body).toEqual({
      kind: 'json',
      value: {
        data: [
          {
            All_day: false,
            Start_DateTime: '2026-03-05T09:00:00+00:00',
            End_DateTime: '2026-03-05T10:00:00+00:00',
          },
        ],
      },
    });
  });

  it('refuses an attendee with neither a record nor an address', async () => {
    const { http } = fakeHttp([]);
    const input = MeetingCreate.parse({
      startAt: '2026-03-02T09:00:00Z',
      endAt: '2026-03-02T10:00:00Z',
      allDay: false,
      links: [contact],
      attendees: [{ name: 'Ada' }],
    });
    expect(codeOf(await meetings.create(callContext(http, cache), input))).toBe('validation_failed');
  });
});
