import { FieldDefinition, TaskUpdate } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { taskCreated, taskOf, taskProperties } from '../../src/map/task.js';

const definitions = [
  FieldDefinition.parse({
    objectType: 'task',
    key: 'region',
    label: 'Region',
    type: 'text',
    custom: true,
    required: false,
    readOnly: false,
  }),
];
const view = { definitions, settings: TenantSettings.parse({}) };
const write = (changes: object) => TaskUpdate.parse(changes);
const record = (properties: Record<string, string | null>) => ({
  id: '51',
  properties,
  createdAt: '2026-01-02T03:04:05.000Z',
  updatedAt: '2026-01-03T03:04:05.000Z',
});

describe('taskOf', () => {
  it('maps the text, the owner, the due time, the status, the priority, the custom fields and the links', () => {
    const links = [{ objectType: 'contact', id: '31' }] as const;
    const task = taskOf(
      record({
        hs_task_subject: 'Send the proposal',
        hs_task_body: 'With the new prices.',
        hubspot_owner_id: '77',
        hs_timestamp: '2026-02-01T09:00:00.000Z',
        hs_task_status: 'WAITING',
        hs_task_priority: 'MEDIUM',
        region: 'North',
      }),
      view,
      links,
    );
    expect(task).toEqual({
      id: '51',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-03T03:04:05.000Z',
      subject: 'Send the proposal',
      body: 'With the new prices.',
      ownerId: '77',
      due: { kind: 'instant', at: '2026-02-01T09:00:00.000Z' },
      done: false,
      taskStatus: 'WAITING',
      priority: 'normal',
      customFields: { region: { type: 'text', value: 'North' } },
      links,
    });
  });

  it('is done when the status is COMPLETED', () => {
    expect(taskOf(record({ hs_task_status: 'COMPLETED' }), view).done).toBe(true);
  });

  it('leaves out an empty due time, status and priority, and a priority it does not know', () => {
    const task = taskOf(record({ hs_timestamp: '', hs_task_status: null, hs_task_priority: 'NONE' }), view);
    expect([task.due, task.taskStatus, task.priority, task.done, task.links]).toEqual([
      undefined,
      undefined,
      undefined,
      false,
      [],
    ]);
  });
});

describe('taskProperties', () => {
  it('sends the text, the owner, the due time, the priority and the custom fields, and no links', () => {
    const changes = write({
      subject: 'Call back',
      ownerId: '77',
      due: { kind: 'instant', at: '2026-02-01T09:00:00Z' },
      priority: 'high',
      customFields: { region: { type: 'text', value: 'South' } },
      links: [{ objectType: 'contact', id: '31' }],
    });
    expect(taskProperties(changes, view, [])).toEqual({
      ok: true,
      value: {
        hs_task_subject: 'Call back',
        hubspot_owner_id: '77',
        hs_timestamp: '2026-02-01T09:00:00Z',
        hs_task_priority: 'HIGH',
        region: 'South',
      },
    });
  });

  it('sends COMPLETED for done and NOT_STARTED for not done when no status is given', () => {
    const sent = [true, false].map((done) => taskProperties(write({ done }), view, []));
    expect(sent).toEqual([
      { ok: true, value: { hs_task_status: 'COMPLETED' } },
      { ok: true, value: { hs_task_status: 'NOT_STARTED' } },
    ]);
  });

  it('sends the status as given when done agrees with it', () => {
    expect(taskProperties(write({ done: false, taskStatus: 'WAITING' }), view, [])).toEqual({
      ok: true,
      value: { hs_task_status: 'WAITING' },
    });
  });

  it('refuses a status that disagrees with done', () => {
    const got = taskProperties(write({ done: true, taskStatus: 'WAITING' }), view, []);
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'taskStatus' }] } });
  });

  it('refuses a due date, because the CRM keeps the moment a task is due', () => {
    const got = taskProperties(write({ due: { kind: 'date', date: '2026-02-01' } }), view, []);
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'due' }] } });
  });

  it('empties the properties behind the fields named in clear', () => {
    expect(taskProperties(write({}), view, ['priority', 'body'])).toEqual({
      ok: true,
      value: { hs_task_body: '', hs_task_priority: '' },
    });
  });
});

describe('taskCreated', () => {
  it('links the task with the default type of each object and sets nothing else', () => {
    const links = [
      { objectType: 'contact', id: '31' },
      { objectType: 'company', id: '6' },
      { objectType: 'deal', id: '9' },
    ];
    expect(taskCreated(write({ links }))).toEqual({
      ok: true,
      value: {
        properties: {},
        associations: [
          { id: '31', typeId: 204 },
          { id: '6', typeId: 192 },
          { id: '9', typeId: 216 },
        ],
        linked: links,
      },
    });
  });

  it('refuses a link to a record a task cannot link to', () => {
    const got = taskCreated(write({ links: [{ objectType: 'user', id: '5' }] }));
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'links.0' }] } });
  });
});
