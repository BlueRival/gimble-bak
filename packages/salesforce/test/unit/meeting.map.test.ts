import { FieldDefinition, Instant, Meeting, MeetingUpdate } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { meetingOf, meetingSent } from '../../src/map/meeting.js';
import { SObject } from '../../src/vendor/sobject.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'meeting',
    key,
    label: key,
    type,
    custom: false,
    required: false,
    readOnly: false,
    ...rest,
  });

const definitions = [
  define('Id', 'text', { unifiedField: 'id', readOnly: true }),
  define('Subject', 'text', { unifiedField: 'subject' }),
  define('Description', 'textarea', { unifiedField: 'body' }),
  define('Location', 'text', { unifiedField: 'location' }),
  define('StartDateTime', 'datetime', { unifiedField: 'startAt' }),
  define('EndDateTime', 'datetime', { unifiedField: 'endAt' }),
  define('IsAllDayEvent', 'boolean', { unifiedField: 'allDay' }),
  define('WhoId', 'reference', { unifiedField: 'links' }),
  define('WhatId', 'reference', { unifiedField: 'links' }),
  define('OwnerId', 'reference', { unifiedField: 'ownerId' }),
  define('Region__c', 'text', { custom: true }),
];
const view = { definitions, settings: TenantSettings.parse({ defaultCurrency: 'USD' }) };

const contact = '003000000000001AAA';
const deal = '006000000000001AAA';

const event = (extra: object = {}) =>
  SObject.parse({
    attributes: { type: 'Event', url: '/services/data/v67.0/sobjects/Event/00U000000000002AAA' },
    Id: '00U000000000002AAA',
    CreatedDate: '2026-01-02T03:04:05.000+0000',
    SystemModstamp: '2026-02-03T04:05:06.000+0000',
    Subject: 'Renewal review',
    Description: 'Walk through the new terms',
    Location: 'Room 4',
    IsAllDayEvent: false,
    ActivityDate: '2026-03-04',
    ActivityDateTime: '2026-03-04T15:00:00.000+0000',
    StartDateTime: '2026-03-04T15:00:00.000+0000',
    EndDateTime: '2026-03-04T16:30:00.000+0000',
    EndDate: '2026-03-04',
    DurationInMinutes: 90,
    OwnerId: '005000000000001AAA',
    Owner: { attributes: { type: 'Name' }, Type: 'User' },
    WhoId: contact,
    Who: { attributes: { type: 'Name' }, Type: 'Contact' },
    WhatId: deal,
    What: { attributes: { type: 'Name' }, Type: 'Opportunity' },
    Region__c: 'West',
    ...extra,
  });

const allDay = (extra: object = {}) =>
  event({
    IsAllDayEvent: true,
    ActivityDate: '2026-03-04',
    ActivityDateTime: null,
    StartDateTime: '2026-03-04T08:00:00.000+0000',
    EndDateTime: '2026-03-05T08:00:00.000+0000',
    EndDate: '2026-03-05',
    DurationInMinutes: 2880,
    ...extra,
  });

const current = meetingOf(event(), view);
const sent = (changes: object, now?: Meeting) =>
  meetingSent({ ...MeetingUpdate.parse(changes), current: now }, view, []);

describe('meetingOf', () => {
  it('reads a meeting with its times, place and links', () => {
    expect(meetingOf(event(), view)).toEqual({
      id: '00U000000000002AAA',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-02-03T04:05:06.000Z',
      customFields: { Region__c: { type: 'text', value: 'West' } },
      subject: 'Renewal review',
      body: 'Walk through the new terms',
      ownerId: '005000000000001AAA',
      links: [
        { objectType: 'contact', id: contact },
        { objectType: 'deal', id: deal },
      ],
      startAt: '2026-03-04T15:00:00.000Z',
      endAt: '2026-03-04T16:30:00.000Z',
      allDay: false,
      location: 'Room 4',
      attendees: [],
    });
  });

  it('reads the start from ActivityDateTime and the end from the length when the newer fields are empty', () => {
    const read = meetingOf(event({ StartDateTime: null, EndDateTime: null }), view);
    expect([read.startAt, read.endAt]).toEqual(['2026-03-04T15:00:00.000Z', '2026-03-04T16:30:00.000Z']);
    const still = meetingOf(event({ EndDateTime: null, DurationInMinutes: null }), view);
    expect(still.endAt).toBe('2026-03-04T15:00:00.000Z');
  });

  it('reads an all-day meeting from midnight UTC of its first day to midnight UTC after its last day', () => {
    const read = meetingOf(allDay(), view);
    expect([read.startAt, read.endAt, read.allDay]).toEqual([
      '2026-03-04T00:00:00.000Z',
      '2026-03-06T00:00:00.000Z',
      true,
    ]);
    expect(meetingOf(allDay({ EndDate: null }), view).endAt).toBe('2026-03-05T00:00:00.000Z');
  });

  it('takes the first day of an all-day meeting from its start when the date is empty', () => {
    const read = meetingOf(allDay({ ActivityDate: null, EndDate: null }), view);
    expect([read.startAt, read.endAt]).toEqual(['2026-03-04T00:00:00.000Z', '2026-03-05T00:00:00.000Z']);
  });

  it('throws for a row with no start, which the CRM never sends', () => {
    expect(() => meetingOf(event({ StartDateTime: null, ActivityDateTime: null }), view)).toThrow();
    const bare = { StartDateTime: null, ActivityDateTime: null, EndDateTime: null };
    expect(() => meetingOf(event(bare), view)).toThrow();
    expect(() => meetingOf(allDay({ ...bare, ActivityDate: null, EndDate: null }), view)).toThrow();
  });

  it('leaves out an owner that is a queue, an empty place, and a link to a record with no unified type', () => {
    const read = meetingOf(event({ Owner: { Type: 'Queue' }, Location: null, What: { Type: 'Case' } }), view);
    expect(read).not.toHaveProperty('ownerId');
    expect(read).not.toHaveProperty('location');
    expect(read.links).toEqual([{ objectType: 'contact', id: contact }]);
  });
});

describe('meetingSent', () => {
  it('sends the subject, body, place and links, and no timing when the change gives none', () => {
    const links = [{ objectType: 'lead', id: '00Q000000000001AAA' }];
    expect(sent({ subject: 'Kickoff', body: 'Agenda', location: 'Online', links })).toEqual({
      ok: true,
      value: {
        Subject: 'Kickoff',
        Description: 'Agenda',
        Location: 'Online',
        WhoId: '00Q000000000001AAA',
        WhatId: null,
      },
    });
  });

  it('sends the whole timing of a meeting that is not all day', () => {
    const changes = { startAt: '2026-04-01T09:00:00Z', endAt: '2026-04-01T09:45:00Z', allDay: false };
    expect(sent(changes)).toEqual({
      ok: true,
      value: {
        IsAllDayEvent: false,
        StartDateTime: '2026-04-01T09:00:00.000Z',
        EndDateTime: '2026-04-01T09:45:00.000Z',
      },
    });
  });

  it('keeps the length of the meeting when a change moves only the start', () => {
    expect(sent({ startAt: '2026-04-01T09:00:00Z' }, current)).toEqual({
      ok: true,
      value: {
        IsAllDayEvent: false,
        StartDateTime: '2026-04-01T09:00:00.000Z',
        EndDateTime: '2026-04-01T10:30:00.000Z',
      },
    });
  });

  it('keeps the start when a change gives only the end', () => {
    expect(sent({ endAt: '2026-03-04T17:00:00Z' }, current)).toMatchObject({
      ok: true,
      value: { StartDateTime: '2026-03-04T15:00:00.000Z', EndDateTime: '2026-03-04T17:00:00.000Z' },
    });
  });

  it('sends an all-day meeting as its first day and its length in whole days', () => {
    const changes = { startAt: '2026-04-01T00:00:00Z', endAt: '2026-04-03T00:00:00Z', allDay: true };
    expect(sent(changes)).toEqual({
      ok: true,
      value: { IsAllDayEvent: true, ActivityDate: '2026-04-01', DurationInMinutes: 2880 },
    });
  });

  it('refuses an all-day meeting that does not start at midnight UTC or does not last whole days', () => {
    const late = sent({ startAt: '2026-04-01T08:00:00Z', endAt: '2026-04-02T08:00:00Z', allDay: true });
    expect(late).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'startAt' }] } });
    const part = sent({ startAt: '2026-04-01T00:00:00Z', endAt: '2026-04-01T12:00:00Z', allDay: true });
    expect(part).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'endAt' }] } });
  });

  it('refuses a meeting that ends before it starts, and a new end with no start', () => {
    const backwards = sent({ startAt: '2026-04-01T10:00:00Z', endAt: '2026-04-01T09:00:00Z', allDay: false });
    expect(backwards).toMatchObject({ ok: false, error: { issues: [{ path: 'endAt' }] } });
    expect(sent({ endAt: '2026-04-01T09:00:00Z' })).toMatchObject({
      ok: false,
      error: { issues: [{ path: 'startAt' }] },
    });
  });

  it('turns a meeting all day from what it already has', () => {
    const day = meetingOf(event({ StartDateTime: '2026-03-04T00:00:00.000+0000' }), view);
    expect(sent({ allDay: true }, day)).toMatchObject({ ok: false, error: { issues: [{ path: 'endAt' }] } });
    const whole = { ...day, endAt: Instant.parse('2026-03-05T00:00:00.000Z') };
    expect(sent({ allDay: true }, whole)).toEqual({
      ok: true,
      value: { IsAllDayEvent: true, ActivityDate: '2026-03-04', DurationInMinutes: 1440 },
    });
  });

  it('empties the fields to clear, and refuses two links of one kind', () => {
    const cleared = meetingSent(MeetingUpdate.parse({}), view, ['location', 'body']);
    expect(cleared).toEqual({ ok: true, value: { Location: null, Description: null } });
    const links = [
      { objectType: 'contact', id: contact },
      { objectType: 'lead', id: '00Q000000000001AAA' },
    ];
    expect(sent({ links })).toMatchObject({ ok: false, error: { issues: [{ path: 'links' }] } });
  });
});
