import { FieldDefinition, TaskUpdate } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { statusFor, taskColumns, taskOf, taskSent } from '../../src/map/task.js';
import { SObject } from '../../src/vendor/sobject.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'task',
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
  define('ActivityDate', 'date', { unifiedField: 'due' }),
  define('Status', 'enum', { unifiedField: 'taskStatus', options: [{ key: 'Completed', label: 'C', active: true }] }),
  define('Priority', 'enum', { unifiedField: 'priority', options: [{ key: 'High', label: 'H', active: true }] }),
  define('WhoId', 'reference', { unifiedField: 'links' }),
  define('WhatId', 'reference', { unifiedField: 'links' }),
  define('OwnerId', 'reference', { unifiedField: 'ownerId' }),
  define('Region__c', 'text', { custom: true }),
];
const view = { definitions, settings: TenantSettings.parse({ defaultCurrency: 'USD' }) };

const contact = '003000000000001AAA';
const deal = '006000000000001AAA';

const task = (extra: object = {}) =>
  SObject.parse({
    attributes: { type: 'Task', url: '/services/data/v67.0/sobjects/Task/00T000000000001AAA' },
    Id: '00T000000000001AAA',
    CreatedDate: '2026-01-02T03:04:05.000+0000',
    SystemModstamp: '2026-02-03T04:05:06.000+0000',
    Subject: 'Send the quote',
    Description: 'With the new prices',
    ActivityDate: '2026-03-04',
    Status: 'Not Started',
    IsClosed: false,
    Priority: 'High',
    CompletedDateTime: null,
    OwnerId: '005000000000001AAA',
    Owner: { attributes: { type: 'Name' }, Type: 'User' },
    WhoId: contact,
    Who: { attributes: { type: 'Name' }, Type: 'Contact' },
    WhatId: deal,
    What: { attributes: { type: 'Name' }, Type: 'Opportunity' },
    Region__c: 'West',
    ...extra,
  });

const sent = (changes: object, clear: readonly string[] = []) => taskSent(TaskUpdate.parse(changes), view, clear);

describe('taskOf', () => {
  it('reads a task with its links, due date, status and priority', () => {
    expect(taskOf(task(), view)).toEqual({
      id: '00T000000000001AAA',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-02-03T04:05:06.000Z',
      customFields: { Region__c: { type: 'text', value: 'West' } },
      subject: 'Send the quote',
      body: 'With the new prices',
      ownerId: '005000000000001AAA',
      links: [
        { objectType: 'contact', id: contact },
        { objectType: 'deal', id: deal },
      ],
      due: { kind: 'date', date: '2026-03-04' },
      done: false,
      priority: 'high',
      taskStatus: 'Not Started',
    });
  });

  it('reads a closed task with the time it was closed', () => {
    const got = taskOf(
      task({ IsClosed: true, Status: 'Completed', CompletedDateTime: '2026-03-05T10:00:00.000+0000' }),
      view,
    );
    expect(got).toMatchObject({ done: true, taskStatus: 'Completed', completedAt: '2026-03-05T10:00:00.000Z' });
  });

  it('links a lead and a company, and leaves out a link to an object with no unified type', () => {
    const lead = task({
      WhoId: '00Q000000000001AAA',
      Who: { Type: 'Lead' },
      WhatId: '001000000000001AAA',
      What: { Type: 'Account' },
    });
    expect(taskOf(lead, view).links).toEqual([
      { objectType: 'lead', id: '00Q000000000001AAA' },
      { objectType: 'company', id: '001000000000001AAA' },
    ]);
    const other = task({ WhoId: null, Who: null, WhatId: '500000000000001AAA', What: { Type: 'Case' } });
    expect(taskOf(other, view).links).toEqual([]);
  });

  it('leaves out an owner that is a queue, a priority with no unified value, and an empty due date', () => {
    const got = taskOf(task({ Owner: { Type: 'Queue' }, Priority: 'Urgent', ActivityDate: null }), view);
    expect(got).not.toHaveProperty('ownerId');
    expect(got).not.toHaveProperty('priority');
    expect(got).not.toHaveProperty('due');
  });

  it('leaves out the links when the kinds of the linked records cannot be read', () => {
    expect(taskOf(task({ Who: 'Contact' }), view)).toMatchObject({ links: [] });
  });

  it('reads a task with no subject, status or links', () => {
    const got = taskOf(SObject.parse({ Id: '00T000000000002AAA' }), view);
    expect(got).toEqual({ id: '00T000000000002AAA', customFields: {}, links: [], done: false });
  });
});

describe('taskColumns', () => {
  it('reads the kinds of the owner and the linked records', () => {
    expect(taskColumns(['Id', 'WhoId'])).toEqual(['Id', 'WhoId', 'Owner.Type', 'Who.Type', 'What.Type']);
  });
});

describe('taskSent', () => {
  it('sends the details, the due date, the status, the priority and the links', () => {
    const changes = {
      subject: 'Call back',
      body: 'About the quote',
      ownerId: '005000000000001AAA',
      due: { kind: 'date', date: '2026-04-01' },
      taskStatus: 'Completed',
      priority: 'low',
      links: [
        { objectType: 'deal', id: deal },
        { objectType: 'contact', id: contact },
      ],
      customFields: { Region__c: { type: 'text', value: 'East' } },
    };
    expect(sent(changes)).toEqual({
      ok: true,
      value: {
        Subject: 'Call back',
        Description: 'About the quote',
        OwnerId: '005000000000001AAA',
        ActivityDate: '2026-04-01',
        Status: 'Completed',
        Priority: 'Low',
        WhoId: contact,
        WhatId: deal,
        Region__c: 'East',
      },
    });
  });

  it('empties the link the links leave out, and the fields to clear', () => {
    const got = sent({ links: [{ objectType: 'lead', id: '00Q000000000001AAA' }] }, ['due', 'body']);
    expect(got).toEqual({
      ok: true,
      value: { Description: null, ActivityDate: null, WhoId: '00Q000000000001AAA', WhatId: null },
    });
  });

  it('sends nothing for done, which the status carries', () => {
    expect(sent({ done: true })).toEqual({ ok: true, value: {} });
  });

  it('refuses a due moment', () => {
    const got = sent({ due: { kind: 'instant', at: '2026-04-01T10:00:00.000Z' } });
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'due' }] } });
  });

  it('refuses two people, two records, or a link to an object a task cannot link to', () => {
    const twoPeople = [
      { objectType: 'contact', id: contact },
      { objectType: 'lead', id: '00Q000000000001AAA' },
    ];
    const twoRecords = [
      { objectType: 'company', id: '001000000000001AAA' },
      { objectType: 'deal', id: deal },
    ];
    for (const links of [twoPeople, twoRecords, [{ objectType: 'user', id: '005000000000001AAA' }]])
      expect(sent({ links })).toMatchObject({ ok: false, error: { issues: [{ path: 'links' }] } });
  });
});

describe('statusFor', () => {
  const status = (ApiName: string, IsClosed: boolean, IsDefault = false) => ({ ApiName, IsClosed, IsDefault });
  const statuses = [status('In Progress', false), status('Not Started', false, true), status('Completed', true)];

  it('keeps the status given when it agrees with done, or names no status the account has', () => {
    expect(statusFor(statuses, { done: true, taskStatus: 'Completed' })).toEqual({ ok: true, value: 'Completed' });
    expect(statusFor(statuses, { done: false, taskStatus: 'Paused' })).toEqual({ ok: true, value: 'Paused' });
  });

  it('refuses a status that does not agree with done', () => {
    for (const changes of [
      { done: true, taskStatus: 'In Progress' },
      { done: false, taskStatus: 'Completed' },
    ])
      expect(statusFor(statuses, changes)).toMatchObject({ ok: false, error: { issues: [{ path: 'taskStatus' }] } });
  });

  it('picks the first closed status for a done task, and the default open one for an open task', () => {
    expect(statusFor(statuses, { done: true })).toEqual({ ok: true, value: 'Completed' });
    expect(statusFor(statuses, { done: false })).toEqual({ ok: true, value: 'Not Started' });
  });

  it('picks the first open status when the default is closed, and refuses when there is none to pick', () => {
    const closedDefault = [status('Completed', true, true), status('Waiting', false)];
    expect(statusFor(closedDefault, { done: false })).toEqual({ ok: true, value: 'Waiting' });
    const open = statusFor([status('Waiting', false)], { done: true });
    expect(open).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'done' }] } });
    const closed = statusFor([status('Completed', true)], { done: false });
    expect(closed).toMatchObject({ ok: false, error: { message: expect.stringContaining('no open task status') } });
  });
});
