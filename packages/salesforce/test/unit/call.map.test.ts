import { CallUpdate, FieldDefinition } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { callColumns, callFilter, callOf, callSent } from '../../src/map/call.js';
import { SObject } from '../../src/vendor/sobject.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'call',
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
  define('ActivityDate', 'date', { unifiedField: 'at' }),
  define('CallType', 'enum', { unifiedField: 'direction' }),
  define('CallDurationInSeconds', 'number', { unifiedField: 'durationSeconds' }),
  define('CallDisposition', 'text', { unifiedField: 'outcome' }),
  define('WhoId', 'reference', { unifiedField: 'links' }),
  define('WhatId', 'reference', { unifiedField: 'links' }),
  define('OwnerId', 'reference', { unifiedField: 'ownerId' }),
  define('Region__c', 'text', { custom: true }),
];
const view = { definitions, settings: TenantSettings.parse({ defaultCurrency: 'USD' }) };

const contact = '003000000000001AAA';
const company = '001000000000001AAA';

const call = (extra: object = {}) =>
  SObject.parse({
    attributes: { type: 'Task', url: '/services/data/v67.0/sobjects/Task/00T000000000002AAA' },
    Id: '00T000000000002AAA',
    CreatedDate: '2026-01-02T03:04:05.000+0000',
    SystemModstamp: '2026-02-03T04:05:06.000+0000',
    Subject: 'Call about the renewal',
    Description: 'They want a longer term',
    ActivityDate: '2026-03-04',
    CallType: 'Outbound',
    CallDurationInSeconds: 420,
    CallDisposition: 'Call back next week',
    OwnerId: '005000000000001AAA',
    Owner: { attributes: { type: 'Name' }, Type: 'User' },
    WhoId: contact,
    Who: { attributes: { type: 'Name' }, Type: 'Contact' },
    WhatId: company,
    What: { attributes: { type: 'Name' }, Type: 'Account' },
    Region__c: 'West',
    ...extra,
  });

const sent = (changes: object, clear: readonly string[] = []) => callSent(CallUpdate.parse(changes), view, clear);

describe('callOf', () => {
  it('reads a call with its day, direction, length, outcome and links', () => {
    expect(callOf(call(), view)).toEqual({
      id: '00T000000000002AAA',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-02-03T04:05:06.000Z',
      customFields: { Region__c: { type: 'text', value: 'West' } },
      subject: 'Call about the renewal',
      body: 'They want a longer term',
      ownerId: '005000000000001AAA',
      links: [
        { objectType: 'contact', id: contact },
        { objectType: 'company', id: company },
      ],
      at: '2026-03-04T00:00:00.000Z',
      direction: 'outbound',
      durationSeconds: 420,
      outcome: 'Call back next week',
    });
  });

  it('reads an internal call as one with no direction, and a call with no date on the day it was made', () => {
    const read = callOf(call({ CallType: 'Internal', ActivityDate: null, CallDurationInSeconds: null }), view);
    expect(read).not.toHaveProperty('direction');
    expect(read).not.toHaveProperty('durationSeconds');
    expect(read.at).toBe('2026-01-02T00:00:00.000Z');
    expect(callOf(call({ CallType: null }), view)).not.toHaveProperty('direction');
  });

  it('throws for a row with no date at all, which the CRM never sends: CreatedDate is a system field', () => {
    expect(() => callOf(call({ ActivityDate: null, CreatedDate: null }), view)).toThrow();
  });

  it('leaves out an owner that is a queue', () => {
    expect(callOf(call({ Owner: { Type: 'Queue' } }), view)).not.toHaveProperty('ownerId');
  });
});

describe('callSent', () => {
  it('sends the day of the call, its direction, length and outcome', () => {
    const changes = { at: '2026-03-05T00:00:00Z', direction: 'inbound', durationSeconds: 60, outcome: 'Reached' };
    expect(sent(changes)).toEqual({
      ok: true,
      value: { ActivityDate: '2026-03-05', CallType: 'Inbound', CallDurationInSeconds: 60, CallDisposition: 'Reached' },
    });
  });

  it('sends links in WhoId and WhatId, and refuses two of one kind', () => {
    const links = [
      { objectType: 'lead', id: '00Q000000000001AAA' },
      { objectType: 'deal', id: '006000000000001AAA' },
    ];
    expect(sent({ links })).toEqual({
      ok: true,
      value: { WhoId: '00Q000000000001AAA', WhatId: '006000000000001AAA' },
    });
    const two = [...links, { objectType: 'contact', id: contact }];
    expect(sent({ links: two })).toMatchObject({ ok: false, error: { issues: [{ path: 'links' }] } });
  });

  it('empties the fields to clear', () => {
    expect(sent({ subject: 'Follow up' }, ['outcome', 'durationSeconds'])).toEqual({
      ok: true,
      value: { CallDisposition: null, CallDurationInSeconds: null, Subject: 'Follow up' },
    });
  });

  it('marks a new call as a closed call when given the status to close it with', () => {
    expect(callSent({ ...CallUpdate.parse({ subject: 'Hi' }), closedStatus: 'Completed' }, view, [])).toEqual({
      ok: true,
      value: { Subject: 'Hi', TaskSubtype: 'Call', Status: 'Completed' },
    });
  });
});

describe('the rows that are calls', () => {
  it('are the task rows with the call subtype, read with the kinds of their owner and links', () => {
    expect(callFilter).toBe("TaskSubtype = 'Call'");
    expect(callColumns(['Subject'])).toEqual(['Subject', 'Owner.Type', 'Who.Type', 'What.Type']);
  });
});
