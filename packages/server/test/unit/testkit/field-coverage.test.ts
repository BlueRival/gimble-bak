import { type FieldCapability, FieldDefinition } from '@gimble/server';
import type { JsonObject } from '@gimble/server/connector';
import { describe, expect, test } from 'vitest';
import { coverageProblems, fieldGaps } from '../../../src/testkit/field-coverage.js';
import { CallFixture } from '../../../src/testkit/fixtures.js';
import { features, field as capability } from '../../testkit/mock-connector.js';

const source = 'https://developer.example.com/docs';
const field = (key: string, type: string, more: JsonObject = {}) =>
  FieldDefinition.parse({
    objectType: 'company',
    key,
    label: key,
    type,
    custom: true,
    required: false,
    readOnly: false,
    ...more,
  });
const ok = { status: 200, body: {} };
const reads = (customFields: JsonObject) =>
  CallFixture.parse({
    source,
    operation: 'get',
    input: { id: 'c-1' },
    responses: [ok],
    expect: { ok: true, customFields },
  });
const request = { method: 'POST', url: 'https://api.example.com/companies' };
const writes = (operation: string, input: JsonObject, withRequest = true) =>
  CallFixture.parse({
    source,
    operation,
    input,
    ...(withRequest && { request }),
    responses: [ok],
    expect: { ok: true },
  });
const creates = (customFields: JsonObject, withRequest = true) =>
  writes('create', { name: 'Example Ltd', customFields }, withRequest);
const tier = field('tier', 'text');
const gold = { tier: { type: 'text', value: 'gold' } };
const tierRead = reads(gold);
const tierWrite = creates(gold);
const noRead = (types: string) => `no call fixture returns a custom field of type ${types}.`;
const noWrite = (types: string) => `no create or update fixture with a request writes a custom field of type ${types}.`;

describe('coverageProblems', () => {
  test('finds nothing when the fixtures read and write every custom field type', () => {
    expect(coverageProblems([tier], [tierRead, tierWrite])).toEqual([]);
  });

  test('names each type that no fixture reads or writes, once, in the order of the definitions', () => {
    const types = [tier, field('size', 'number'), field('due', 'date'), field('rank', 'number')];
    expect(coverageProblems(types, [tierRead, tierWrite])).toEqual([noRead('number, date'), noWrite('number, date')]);
  });

  test('asks for no standard field and no field of type unsupported', () => {
    const standard = field('name', 'text', { custom: false, unifiedField: 'name' });
    expect(coverageProblems([standard, field('map', 'unsupported')], [])).toEqual([]);
  });

  test('asks for no write of a read-only type', () => {
    const score = field('score', 'number', { readOnly: true });
    expect(coverageProblems([score], [reads({ score: { type: 'number', value: '1' } })])).toEqual([]);
  });

  test('counts no write without a recorded request', () => {
    expect(coverageProblems([tier], [tierRead, creates(gold, false)])).toEqual([noWrite('text')]);
  });

  test('counts the changes of an update, and no clear', () => {
    const update = (change: JsonObject) => writes('update', { id: 'c-1', changes: { customFields: { tier: change } } });
    expect(coverageProblems([tier], [tierRead, update({ type: 'text', value: 'silver' })])).toEqual([]);
    expect(coverageProblems([tier], [tierRead, update({ type: 'clear' })])).toEqual([noWrite('text')]);
  });

  test('counts no read from an error fixture', () => {
    const failed = CallFixture.parse({ ...tierRead, expect: { ok: false, code: 'not_found', retryable: false } });
    expect(coverageProblems([tier], [failed, tierWrite])).toEqual([noRead('text')]);
  });

  test('counts no write from a get with a request', () => {
    expect(coverageProblems([tier], [CallFixture.parse({ ...tierRead, request })])).toEqual([noWrite('text')]);
  });

  test('counts no write whose custom fields do not fit', () => {
    expect(coverageProblems([tier], [tierRead, creates({ tier: 'gold' })])).toEqual([noWrite('text')]);
  });
});

const listing = (fields: Readonly<Record<string, Partial<FieldCapability>>>) => {
  const listed = Object.entries(fields).map(([key, more]) => [key, { ...capability(), ...more }]);
  return { ...features({ fields: Object.fromEntries(listed) }), operations: [] };
};
const nameAndPhone = listing({ name: {}, phone: {} });
const record = { id: 'c-1', name: 'Example Ltd', phone: '+1 555 0100', customFields: {} };
const unread = (names: string) => `no call fixture returns ${names}, which capabilities() lists as readable.`;
const unwritten = (names: string) =>
  `no create or update fixture writes ${names}, which capabilities() lists as writable.`;

describe('fieldGaps', () => {
  test('finds nothing when the fixtures read and write every field capabilities() lists', () => {
    const create = writes('create', { name: 'Example Ltd', phone: '+1 555 0100' });
    expect(fieldGaps(nameAndPhone, [create], [record])).toEqual([]);
  });

  test('names each field no record holds and no write puts in, in the order capabilities() lists them', () => {
    const fields = listing({ name: {}, phone: {}, website: {}, industry: {} });
    const create = writes('create', { name: 'Example Ltd', website: 'https://example.com' });
    expect(fieldGaps(fields, [create], [{ id: 'c-1', name: 'Example Ltd', website: 'https://example.com' }])).toEqual([
      unread('phone, industry'),
      unwritten('phone, industry'),
    ]);
  });

  test('asks for no read of a field that is not readable and no write of a field that is never writable', () => {
    const fields = listing({ name: {}, score: { writable: 'never' }, secret: { readable: false } });
    const create = writes('create', { name: 'Example Ltd', secret: 'x' });
    expect(fieldGaps(fields, [create], [{ id: 'c-1', name: 'Example Ltd', score: 1 }])).toEqual([]);
  });

  test('counts a field written only on create or only on update as writable', () => {
    const fields = listing({ name: { writable: 'create_only' }, phone: { writable: 'update_only' } });
    expect(fieldGaps(fields, [], [record])).toEqual([unwritten('name, phone')]);
  });

  test('reads the records of a page, and the record a call returned', () => {
    const page = {
      items: [
        { id: 'c-1', name: 'Example Ltd' },
        { id: 'c-2', phone: '+1 555 0100' },
      ],
    };
    const create = writes('create', { name: 'Example Ltd', phone: '+1 555 0100' });
    expect(fieldGaps(nameAndPhone, [create], [page])).toEqual([]);
    expect(fieldGaps(nameAndPhone, [create], [{ id: 'c-1', name: 'Example Ltd' }, null])).toEqual([unread('phone')]);
  });

  test('counts the changes of an update, and no field it clears', () => {
    const update = writes('update', { id: 'c-1', changes: { name: 'Example Ltd' }, options: { clear: ['phone'] } });
    expect(fieldGaps(nameAndPhone, [update], [record])).toEqual([unwritten('phone')]);
    expect(fieldGaps(nameAndPhone, [writes('update', { id: 'c-1' })], [record])).toEqual([unwritten('name, phone')]);
  });

  test('counts no write from an error fixture or from the input of a call that writes nothing', () => {
    const create = writes('create', { name: 'Example Ltd', phone: '+1 555 0100' });
    const failed = CallFixture.parse({ ...create, expect: { ok: false, code: 'validation_failed', retryable: false } });
    const search = writes('search', { name: 'Example Ltd', phone: '+1 555 0100' });
    expect(fieldGaps(nameAndPhone, [failed, search], [record])).toEqual([unwritten('name, phone')]);
  });
});
