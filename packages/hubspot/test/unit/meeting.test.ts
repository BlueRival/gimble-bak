import { FieldDefinition, MeetingUpdate } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { meetingCreated, meetingOf, meetingProperties } from '../../src/map/meeting.js';

const definitions = [
  FieldDefinition.parse({
    objectType: 'meeting',
    key: 'region',
    label: 'Region',
    type: 'text',
    custom: true,
    required: false,
    readOnly: false,
  }),
];
const view = { definitions, settings: TenantSettings.parse({}) };
const write = (changes: object) => MeetingUpdate.parse(changes);
const record = (properties: Record<string, string | null>) => ({
  id: '52',
  properties,
  createdAt: '2026-01-02T03:04:05.000Z',
  updatedAt: '2026-01-03T03:04:05.000Z',
});
const start = '2026-02-01T09:00:00.000Z';
const end = '2026-02-01T10:00:00.000Z';

describe('meetingOf', () => {
  it('maps every field, the custom fields and the links, with no attendees and no all-day flag', () => {
    const links = [{ objectType: 'contact', id: '31' }] as const;
    const meeting = meetingOf(
      record({
        hs_meeting_title: 'Product demo',
        hs_meeting_body: 'Show the new reports.',
        hubspot_owner_id: '77',
        hs_timestamp: start,
        hs_meeting_start_time: start,
        hs_meeting_end_time: end,
        hs_meeting_location: 'Room 4',
        region: 'North',
      }),
      view,
      links,
    );
    expect(meeting).toEqual({
      id: '52',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-03T03:04:05.000Z',
      subject: 'Product demo',
      body: 'Show the new reports.',
      ownerId: '77',
      startAt: start,
      endAt: end,
      allDay: false,
      location: 'Room 4',
      attendees: [],
      customFields: { region: { type: 'text', value: 'North' } },
      links,
    });
  });

  it('ends a meeting with no end time when it starts', () => {
    const meeting = meetingOf(record({ hs_meeting_start_time: start, hs_meeting_end_time: '' }), view);
    expect([meeting.startAt, meeting.endAt]).toEqual([start, start]);
  });

  it('starts a meeting with no start time at its activity time', () => {
    const meeting = meetingOf(record({ hs_timestamp: start, hs_meeting_end_time: end }), view);
    expect([meeting.startAt, meeting.endAt]).toEqual([start, end]);
  });

  it('starts and ends a meeting with no start and no activity time at its creation', () => {
    const meeting = meetingOf(record({ hs_meeting_start_time: null, hs_timestamp: '' }), view);
    expect([meeting.startAt, meeting.endAt]).toEqual(['2026-01-02T03:04:05.000Z', '2026-01-02T03:04:05.000Z']);
  });
});

describe('meetingProperties', () => {
  it('sends every field, the start also as the activity time, and the custom fields, and no links', () => {
    const changes = write({
      subject: 'Product demo',
      body: 'Show the new reports.',
      ownerId: '77',
      startAt: start,
      endAt: end,
      allDay: false,
      location: 'Room 4',
      attendees: [],
      customFields: { region: { type: 'text', value: 'South' } },
      links: [{ objectType: 'contact', id: '31' }],
    });
    expect(meetingProperties(changes, view, [])).toEqual({
      ok: true,
      value: {
        hs_meeting_title: 'Product demo',
        hs_meeting_body: 'Show the new reports.',
        hubspot_owner_id: '77',
        hs_timestamp: start,
        hs_meeting_start_time: start,
        hs_meeting_end_time: end,
        hs_meeting_location: 'Room 4',
        region: 'South',
      },
    });
  });

  it('empties the properties behind the fields named in clear', () => {
    expect(meetingProperties(write({ endAt: end }), view, ['location', 'body'])).toEqual({
      ok: true,
      value: { hs_meeting_body: '', hs_meeting_location: '', hs_meeting_end_time: end },
    });
  });
});

describe('meetingCreated', () => {
  it('links the meeting with the default type of each object and sets nothing else', () => {
    const links = [
      { objectType: 'contact', id: '31' },
      { objectType: 'company', id: '6' },
      { objectType: 'deal', id: '9' },
    ];
    expect(meetingCreated(write({ links }))).toEqual({
      ok: true,
      value: {
        properties: {},
        associations: [
          { id: '31', typeId: 200 },
          { id: '6', typeId: 188 },
          { id: '9', typeId: 212 },
        ],
        linked: links,
      },
    });
  });

  it('refuses a link to a record a meeting cannot link to', () => {
    const got = meetingCreated(write({ links: [{ objectType: 'lead', id: '5' }] }));
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'links.0' }] } });
  });
});
