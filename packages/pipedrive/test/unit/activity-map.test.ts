import { describe, expect, it } from 'vitest';
import { CustomFieldWrite, FieldDefinition, Instant, LocalDate, RemoteId } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { callFeatures, meetingFeatures, taskFeatures } from '../../src/activity.js';
import { kindOf } from '../../src/map/activity.js';
import { callOf, callSent } from '../../src/map/call.js';
import { meetingOf, meetingSent } from '../../src/map/meeting.js';
import { taskOf, taskSent } from '../../src/map/task.js';
import { VendorActivity } from '../../src/vendor/activity.js';

const view = { definitions: [], settings: TenantSettings.parse({}) };
const activity = (changes: object = {}) =>
  VendorActivity.parse({
    id: 5,
    subject: 'Follow up',
    type: 'task',
    owner_id: 1,
    add_time: '2026-01-01T00:00:00Z',
    update_time: '2026-01-02T00:00:00Z',
    done: false,
    ...changes,
  });
const at = (text: string) => Instant.parse(text);
const company = { objectType: 'company', id: RemoteId.parse('3') } as const;

describe('activities: kinds', () => {
  it('reads call and meeting as their own kinds, and every other type as a task', () => {
    expect([kindOf('call'), kindOf('meeting'), kindOf('lunch'), kindOf(null)]).toEqual([
      'call',
      'meeting',
      'task',
      'task',
    ]);
  });
});

describe('activities: reading', () => {
  it('reads the shared fields, with the contacts first and then the company, deal and lead', () => {
    const raw = activity({
      note: '<p>Call back</p>',
      participants: [
        { person_id: 7, primary: true },
        { person_id: 8, primary: false },
      ],
      person_id: 7,
      org_id: 3,
      deal_id: 4,
      lead_id: 'a1b2',
    });
    expect(taskOf(raw, view)).toMatchObject({
      id: '5',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-02T00:00:00Z',
      subject: 'Follow up',
      body: '<p>Call back</p>',
      ownerId: '1',
      links: [
        { objectType: 'contact', id: '7' },
        { objectType: 'contact', id: '8' },
        { objectType: 'company', id: '3' },
        { objectType: 'deal', id: '4' },
        { objectType: 'lead', id: 'a1b2' },
      ],
    });
  });

  it('reads the person as the contact when there are no participants', () => {
    expect(taskOf(activity({ person_id: 7 }), view).links).toEqual([{ objectType: 'contact', id: '7' }]);
  });

  it('reads a due date with no time as a date, and with a time as a moment in UTC', () => {
    expect(taskOf(activity({ due_date: '2026-02-03' }), view).due).toEqual({ kind: 'date', date: '2026-02-03' });
    expect(taskOf(activity({ due_date: '2026-02-03', due_time: '15:30:00' }), view).due).toEqual({
      kind: 'instant',
      at: '2026-02-03T15:30:00Z',
    });
  });

  it('reads when a done task was done', () => {
    const task = taskOf(activity({ done: true, marked_as_done_time: '2026-01-05T10:00:00Z' }), view);
    expect(task).toMatchObject({ done: true, completedAt: '2026-01-05T10:00:00Z' });
  });

  it('reads a call at its due moment, with its duration in seconds', () => {
    const call = callOf(
      activity({ type: 'call', due_date: '2026-02-03', due_time: '09:05', duration: '01:30:00' }),
      view,
    );
    expect(call).toMatchObject({ at: '2026-02-03T09:05:00Z', durationSeconds: 5400 });
  });

  it('reads a call with no due date at the moment it was added', () => {
    expect(callOf(activity({ type: 'call' }), view).at).toBe('2026-01-01T00:00:00Z');
  });

  it('reads a timed meeting from its start and duration, with its place and attendees', () => {
    const raw = activity({
      type: 'meeting',
      due_date: '2026-02-03',
      due_time: '15:00:00',
      duration: '00:45:00',
      location: { value: '1 Example Road' },
      attendees: [
        { email: 'ann@example.com', name: 'Ann', status: 'accepted', person_id: 7 },
        { email: 'bob@example.com', status: 'noreply', user_id: 2 },
        { email: 'cy@example.com', status: 'maybe' },
      ],
    });
    expect(meetingOf(raw, view)).toMatchObject({
      startAt: '2026-02-03T15:00:00Z',
      endAt: '2026-02-03T15:45:00Z',
      allDay: false,
      location: '1 Example Road',
      attendees: [
        { email: 'ann@example.com', name: 'Ann', response: 'accepted', ref: { objectType: 'contact', id: '7' } },
        { email: 'bob@example.com', response: 'none', ref: { objectType: 'user', id: '2' } },
        { email: 'cy@example.com' },
      ],
    });
  });

  it('reads a timed meeting with no duration as ending when it starts, and an attendee with no status', () => {
    const raw = activity({ type: 'meeting', due_date: '2026-02-03', due_time: '15:00', attendees: [{ name: 'Di' }] });
    expect(meetingOf(raw, view)).toMatchObject({
      startAt: '2026-02-03T15:00:00Z',
      endAt: '2026-02-03T15:00:00Z',
      attendees: [{ name: 'Di' }],
    });
    expect(meetingOf(raw, view).attendees[0]).not.toHaveProperty('response');
  });

  it('reads a meeting with no time as all day, ending at midnight UTC of the next day', () => {
    const meeting = meetingOf(activity({ type: 'meeting', due_date: '2026-02-28' }), view);
    expect(meeting).toMatchObject({ startAt: '2026-02-28T00:00:00Z', endAt: '2026-03-01T00:00:00Z', allDay: true });
  });

  it('reads standard fields that back no unified field as read-only custom fields', () => {
    const busy = FieldDefinition.parse({
      objectType: 'task',
      key: 'busy',
      label: 'Busy',
      type: 'text',
      custom: false,
      required: false,
      readOnly: true,
    });
    const task = taskOf(activity({ busy: 'yes' }), { ...view, definitions: [busy] });
    expect(task.customFields).toEqual({ busy: { type: 'text', value: 'yes' } });
  });
});

describe('activities: writing', () => {
  it('sends the shared fields, the contacts as participants with the first one primary', () => {
    const links = [
      { objectType: 'contact', id: RemoteId.parse('7') },
      { objectType: 'contact', id: RemoteId.parse('8') },
      company,
      { objectType: 'deal', id: RemoteId.parse('4') },
      { objectType: 'lead', id: RemoteId.parse('a1b2') },
    ] as const;
    const customFields = CustomFieldWrite.parse({ abc: { type: 'text', value: 'x' } });
    const sent = taskSent({ subject: 'Hi', body: 'Text', ownerId: RemoteId.parse('1'), links, customFields }, view, {
      clear: [],
    });
    expect(sent).toEqual({
      ok: true,
      value: {
        subject: 'Hi',
        note: 'Text',
        owner_id: 1,
        participants: [
          { person_id: 7, primary: true },
          { person_id: 8, primary: false },
        ],
        org_id: 3,
        deal_id: 4,
        lead_id: 'a1b2',
        custom_fields: { abc: 'x' },
      },
    });
  });

  it('empties the links not given when links are given, and leaves them when they are not', () => {
    expect(taskSent({ links: [company] }, view, { clear: [] })).toEqual({
      ok: true,
      value: { participants: [], org_id: 3, deal_id: null, lead_id: null },
    });
    expect(taskSent({ done: true }, view, { clear: [] })).toEqual({ ok: true, value: { done: true } });
  });

  it('empties the subject and body when they are cleared', () => {
    expect(taskSent({}, view, { clear: ['subject', 'body'] })).toEqual({
      ok: true,
      value: { subject: null, note: null },
    });
  });

  it('refuses an id Pipedrive cannot hold, naming the link', () => {
    for (const objectType of ['deal', 'contact'] as const) {
      const sent = taskSent({ links: [company, { objectType, id: RemoteId.parse('x') }] }, view, { clear: [] });
      expect(sent).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'links.1' }] } });
    }
  });

  it('sends a due date with no time, and a due moment as a date and a time in UTC', () => {
    expect(taskSent({ due: { kind: 'date', date: LocalDate.parse('2026-02-03') } }, view, { clear: [] })).toEqual({
      ok: true,
      value: { due_date: '2026-02-03', due_time: null },
    });
    expect(taskSent({ due: { kind: 'instant', at: at('2026-02-03T09:05:00Z') } }, view, { clear: [] })).toEqual({
      ok: true,
      value: { due_date: '2026-02-03', due_time: '09:05' },
    });
  });

  it('declares whole minutes for every kind of activity, so core refuses a moment off the minute', () => {
    const precisions = [taskFeatures, callFeatures, meetingFeatures].map(({ timePrecision }) => timePrecision);
    expect(precisions).toEqual(['minute', 'minute', 'minute']);
  });

  it('sends a call moment and its duration in hours and minutes', () => {
    expect(callSent({ at: at('2026-02-03T09:05:00Z'), durationSeconds: 5400 }, view, { clear: [] })).toEqual({
      ok: true,
      value: { due_date: '2026-02-03', due_time: '09:05', duration: '1:30' },
    });
    expect(callSent({}, view, { clear: ['durationSeconds'] })).toEqual({ ok: true, value: { duration: null } });
  });

  it('refuses a duration that is not whole minutes', () => {
    const sent = callSent({ durationSeconds: 61 }, view, { clear: [] });
    expect(sent).toMatchObject({ ok: false, error: { issues: [{ path: 'durationSeconds' }] } });
  });
});

describe('meetings: writing', () => {
  it('sends a timed meeting as its start and duration, with its place and attendees', () => {
    const meeting = {
      startAt: at('2026-02-03T15:00:00Z'),
      endAt: at('2026-02-03T15:45:00Z'),
      allDay: false,
      location: '1 Example Road',
      attendees: [
        { email: 'ann@example.com', name: 'Ann', ref: { objectType: 'contact', id: RemoteId.parse('7') } },
        { email: 'bob@example.com', ref: { objectType: 'user', id: RemoteId.parse('2') } },
      ],
    } as const;
    expect(meetingSent(meeting, view, { clear: [] })).toEqual({
      ok: true,
      value: {
        due_date: '2026-02-03',
        due_time: '15:00',
        duration: '0:45',
        location: { value: '1 Example Road' },
        attendees: [
          { email: 'ann@example.com', name: 'Ann', person_id: 7 },
          { email: 'bob@example.com', user_id: 2 },
        ],
      },
    });
  });

  it('sends an all-day meeting as its date alone', () => {
    const meeting = { startAt: at('2026-02-28T00:00:00Z'), endAt: at('2026-03-01T00:00:00Z'), allDay: true };
    expect(meetingSent(meeting, view, { clear: [] })).toEqual({
      ok: true,
      value: { due_date: '2026-02-28', due_time: null, duration: null },
    });
  });

  it('refuses an all-day meeting that is not one whole day, and a meeting that ends before it starts', () => {
    const long = { startAt: at('2026-02-28T00:00:00Z'), endAt: at('2026-03-02T00:00:00Z'), allDay: true };
    expect(meetingSent(long, view, { clear: [] })).toMatchObject({ ok: false, error: { issues: [{ path: 'endAt' }] } });
    const back = { startAt: at('2026-02-28T10:00:00Z'), endAt: at('2026-02-28T09:00:00Z'), allDay: false };
    expect(meetingSent(back, view, { clear: [] })).toMatchObject({ ok: false, error: { issues: [{ path: 'endAt' }] } });
  });

  it('takes the times not given from the meeting as it is, so a new start keeps the length', () => {
    const current = meetingOf(
      activity({ type: 'meeting', due_date: '2026-02-03', due_time: '15:00', duration: '01:00:00' }),
      view,
    );
    expect(meetingSent({ startAt: at('2026-02-04T08:00:00Z') }, view, { clear: [], current })).toEqual({
      ok: true,
      value: { due_date: '2026-02-04', due_time: '08:00', duration: '1:00' },
    });
  });

  it('refuses an attendee linked to a record Pipedrive cannot link one to', () => {
    const attendees = [{ ref: { objectType: 'lead', id: RemoteId.parse('a1b2') } }] as const;
    expect(meetingSent({ attendees }, view, { clear: [] })).toMatchObject({
      ok: false,
      error: { code: 'validation_failed', issues: [{ path: 'attendees.0.ref' }] },
    });
  });

  it('refuses a meeting with no start, and an all-day meeting that does not start at midnight UTC', () => {
    expect(meetingSent({ allDay: true }, view, { clear: [] })).toMatchObject({
      ok: false,
      error: { issues: [{ path: 'startAt' }] },
    });
    const late = { startAt: at('2026-02-28T10:00:00Z'), allDay: true };
    expect(meetingSent(late, view, { clear: [] })).toMatchObject({
      ok: false,
      error: { issues: [{ path: 'startAt' }] },
    });
  });

  it('sends only the start of a meeting when no end is given and none is known', () => {
    expect(meetingSent({ startAt: at('2026-02-03T15:00:00Z') }, view, { clear: [] })).toEqual({
      ok: true,
      value: { due_date: '2026-02-03', due_time: '15:00' },
    });
  });

  it('sends an attendee with no record and an answer, and refuses an attendee id Pipedrive cannot hold', () => {
    const answered = [{ email: 'ann@example.com', response: 'none' }] as const;
    expect(meetingSent({ attendees: answered }, view, { clear: [] })).toEqual({
      ok: true,
      value: { attendees: [{ email: 'ann@example.com', status: 'noreply' }] },
    });
    const bad = [{ ref: { objectType: 'user', id: RemoteId.parse('x') } }] as const;
    expect(meetingSent({ attendees: bad }, view, { clear: [] })).toMatchObject({
      ok: false,
      error: { issues: [{ path: 'attendees.0.ref' }] },
    });
  });

  it('empties the place of a meeting when it is cleared', () => {
    expect(meetingSent({}, view, { clear: ['location'] })).toEqual({ ok: true, value: { location: null } });
  });
});
