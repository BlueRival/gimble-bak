import { describe, expect, test } from 'vitest';
import { optionalFields } from '../../../src/contract/objects.js';
import {
  checkConvert,
  checkCreate,
  checkDelete,
  checkDeleted,
  checkList,
  checkOperation,
  checkSearch,
  checkUpdate,
} from '../../../src/runtime/checks.js';
import { features, field } from '../../samples/features.js';

const refused = (code: 'unsupported' | 'validation_failed', ...paths: string[]) => ({
  ok: false,
  error: { code, issues: paths.map((path) => ({ path })) },
});

describe('queries', () => {
  test('an operation that is not listed is unsupported, and so is an object that is absent', () => {
    const { operations } = { operations: ['list', 'get'] as const };
    expect(checkOperation({ ...features(), operations }, 'get')).toBeUndefined();
    expect(checkOperation({ ...features(), operations }, 'create')).toMatchObject({ error: { code: 'unsupported' } });
    expect(checkOperation(undefined, 'list')).toMatchObject({ error: { code: 'unsupported' } });
  });

  test('a list since a time needs a connection that can do that', () => {
    const modifiedSince = '2026-01-01T00:00:00Z';
    expect(checkList(features(), { modifiedSince })).toBeUndefined();
    const none = features({ modifiedSince: 'none' });
    expect(checkList(none, {})).toBeUndefined();
    expect(checkList(none, { modifiedSince })).toMatchObject(refused('unsupported', 'modifiedSince'));
  });

  test('a search needs a listed field, and a value with something to look for', () => {
    const searchable = features({ searchFields: ['name', 'phone', 'domain', 'email'] });
    expect(checkSearch(features(), { field: 'email', value: 'a@b.c' })).toMatchObject(refused('unsupported', 'field'));
    expect(checkSearch(searchable, { field: 'phone', value: '+1 555' })).toBeUndefined();
    for (const query of [
      { field: 'phone', value: 'none' },
      { field: 'name', value: '  ' },
      { field: 'domain', value: 'https://www.' },
      { field: 'email', value: ' ' },
    ] as const) {
      expect(checkSearch(searchable, query)).toMatchObject(refused('validation_failed', 'value'));
    }
  });

  test('deleted records are listed only as far back as the connection keeps them', () => {
    const now = Date.parse('2026-01-31T00:00:00Z');
    const short = features({ deletedWindowDays: 30 });
    expect(checkDeleted(short, '2026-01-01T00:00:00Z', now)).toBeUndefined();
    expect(checkDeleted(short, '2025-12-31T23:59:59Z', now)).toMatchObject(refused('unsupported', 'since'));
    expect(checkDeleted(features(), '2001-01-01T00:00:00Z', now)).toBeUndefined();
  });

  test('an expected version needs a connection that compares versions', () => {
    const options = { expectedVersion: '7' };
    const loose = features({ optimisticConcurrency: false });
    expect(checkDelete(features(), options)).toBeUndefined();
    expect(checkDelete(loose, {})).toBeUndefined();
    expect(checkDelete(loose, options)).toMatchObject(refused('unsupported', 'expectedVersion'));
  });
});

describe('create', () => {
  const all = features();
  const create = (on: typeof all, input: object) => checkCreate(on, input);

  test('every field that cannot be written is named, whether it is listed or not', () => {
    const fixed = features({ fields: { name: field(), ownerId: field({ writable: 'update_only' }) } });
    expect(create(fixed, { name: 'A', ownerId: '1', domain: 'a.example', customFields: {} })).toMatchObject(
      refused('unsupported', 'ownerId', 'domain'),
    );
  });

  test('a field that cannot be written passes at its empty value, false or an empty list, and only then', () => {
    const held = features({ fields: { name: field(), allDay: field({ writable: 'never' }) } });
    const never = field({ writable: 'never' });
    const lists = features({ fields: { name: field(), attendees: never, allDay: never } });
    expect(create(held, { name: 'A', allDay: false })).toBeUndefined();
    expect(create(lists, { name: 'A', attendees: [], allDay: false })).toBeUndefined();
    expect(create(lists, { name: 'A', attendees: [{ name: 'B' }], allDay: true })).toMatchObject(
      refused('unsupported', 'attendees', 'allDay'),
    );
    const update = (changes: object) => checkUpdate(lists, { changes, options: {}, optional: new Set() });
    expect(update({ name: 'B', attendees: [] })).toBeUndefined();
    expect(update({ allDay: true })).toMatchObject(refused('unsupported', 'allDay'));
  });

  test('a required field that is missing is invalid', () => {
    expect(create(all, { name: 'A' })).toBeUndefined();
    expect(create(all, { ownerId: '1' })).toMatchObject(refused('validation_failed', 'name'));
  });

  test('links beyond the most of their type are invalid, and other types are not counted', () => {
    const linked = features({ fields: { links: field() }, maxLinks: { deal: 1, company: 0 } });
    const link = (objectType: 'deal' | 'company' | 'contact') => ({ objectType, id: '1' });
    expect(checkCreate(linked, { links: [link('contact'), link('deal'), link('contact')] })).toBeUndefined();
    const many = { links: [link('deal'), link('contact'), link('deal'), link('company')] };
    expect(checkCreate(linked, many)).toMatchObject(refused('validation_failed', 'links.2', 'links.3'));
    expect(checkUpdate(linked, { changes: many, options: {}, optional: new Set() })).toMatchObject(
      refused('validation_failed', 'links.2', 'links.3'),
    );
  });

  test('a due of a kind the connection does not list is invalid, and any kind passes when none are listed', () => {
    const moment = features({ fields: { due: field() }, dueKinds: ['instant'] });
    const date = { due: { kind: 'date', date: '2026-02-10' } } as const;
    const instant = { due: { kind: 'instant', at: '2026-02-10T17:00:00Z' } } as const;
    expect(checkCreate(moment, instant)).toBeUndefined();
    expect(checkCreate(moment, date)).toMatchObject(refused('validation_failed', 'due'));
    expect(checkUpdate(moment, { changes: date, options: {}, optional: new Set() })).toMatchObject(
      refused('validation_failed', 'due'),
    );
    expect(checkCreate(features({ fields: { due: field() } }), date)).toBeUndefined();
  });

  test('a moment off the unit the connection keeps is invalid on its path; with no unit set, any moment passes', () => {
    const fields = { at: field(), startAt: field(), endAt: field(), due: field() };
    const daily = features({ fields, timePrecision: 'day' });
    const midnight = '2026-02-10T00:00:00Z';
    expect(checkCreate(daily, { at: midnight, startAt: midnight, endAt: '2026-02-11T00:00:00.000Z' })).toBeUndefined();
    expect(checkCreate(daily, { at: '2026-02-10T00:01:00Z' })).toMatchObject(refused('validation_failed', 'at'));
    const shifted = { startAt: '2026-02-10T00:00:00+01:00', endAt: '2026-02-10T12:00:00Z' };
    expect(checkUpdate(daily, { changes: shifted, options: {}, optional: new Set() })).toMatchObject(
      refused('validation_failed', 'startAt', 'endAt'),
    );
    const minutes = features({ fields, timePrecision: 'minute' });
    expect(checkCreate(minutes, { at: '2026-02-10T17:05:00Z' })).toBeUndefined();
    expect(checkCreate(minutes, { at: '2026-02-10T17:05:00.001Z' })).toMatchObject(refused('validation_failed', 'at'));
    const due = { due: { kind: 'instant', at: '2026-02-10T17:05:30Z' } } as const;
    expect(checkCreate(minutes, due)).toMatchObject(refused('validation_failed', 'due.at'));
    const date = { due: { kind: 'date', date: '2026-02-10' } } as const;
    expect(checkCreate(minutes, date)).toBeUndefined();
    expect(checkCreate(features({ fields }), { at: '2026-02-10T17:05:30.123Z', ...due })).toBeUndefined();
  });
});

describe('update', () => {
  const optional = new Set(optionalFields('company'));
  const all = features({
    fields: {
      name: field({ clearable: false }),
      ownerId: field(),
      domain: field({ clearable: false }),
      website: field({ writable: 'create_only' }),
    },
  });
  const check = (changes: object, options: object = {}) => checkUpdate(all, { changes, options, optional });

  test('something has to change', () => {
    expect(check({})).toMatchObject({ error: { code: 'validation_failed' } });
    expect(check({ customFields: {} })).toMatchObject({ error: { code: 'validation_failed' } });
    expect(check({}, { clear: [] })).toMatchObject({ error: { code: 'validation_failed' } });
    expect(check({ name: 'B' })).toBeUndefined();
    expect(check({ customFields: { region: {} } })).toBeUndefined();
    expect(check({}, { clear: ['ownerId'] })).toBeUndefined();
  });

  test('only optional fields can be cleared, and not while they are also written', () => {
    expect(check({ ownerId: '1' }, { clear: ['name', 'emails', 'nonsense', 'ownerId'] })).toMatchObject(
      refused('validation_failed', 'name', 'emails', 'nonsense', 'ownerId'),
    );
  });

  test('a field the connection cannot empty or write is unsupported, which is said before what is invalid', () => {
    expect(check({ website: 'a.example' }, { clear: ['domain', 'industry', 'name'] })).toMatchObject(
      refused('unsupported', 'website', 'domain', 'industry'),
    );
    const changes: object = { name: 'B' };
    const loose = { ...all, optimisticConcurrency: false };
    expect(checkUpdate(loose, { changes, options: { expectedVersion: '7' }, optional })).toMatchObject(
      refused('unsupported', 'expectedVersion'),
    );
    expect(check({}, { clear: ['website'] })).toMatchObject(refused('unsupported', 'website'));
  });
});

test('a conversion needs a close date for its deal when the connection says so', () => {
  const strict = features({ convertRequires: ['deal.closeDate'] });
  const input = { contact: { mode: 'create' }, company: { mode: 'none' } } as const;
  const deal = { name: 'D' };
  expect(checkConvert(strict, input)).toBeUndefined();
  expect(checkConvert(features(), { ...input, deal })).toBeUndefined();
  expect(checkConvert(strict, { ...input, deal })).toMatchObject(refused('validation_failed', 'deal.closeDate'));
});

test('a conversion needs a deal when the connection says so', () => {
  const needsDeal = features({ convertRequires: ['deal'] });
  const input = { contact: { mode: 'create' }, company: { mode: 'none' } } as const;
  expect(checkConvert(needsDeal, input)).toMatchObject(refused('validation_failed', 'deal'));
  expect(checkConvert(needsDeal, { ...input, deal: { name: 'D' } })).toBeUndefined();
  expect(checkConvert(features(), input)).toBeUndefined();
});
