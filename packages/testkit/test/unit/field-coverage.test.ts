import { FieldDefinition } from 'gimble';
import type { JsonObject } from 'gimble/connector';
import { describe, expect, test } from 'vitest';
import { coverageProblems } from '../../src/field-coverage.js';
import { CallFixture } from '../../src/fixtures.js';

const source = 'https://developer.example.com/docs';
const field = (key: string, type: string, more: JsonObject = {}) => FieldDefinition.parse({
  objectType: 'company', key, label: key, type, custom: true, required: false, readOnly: false, ...more,
});
const ok = { status: 200, body: {} };
const reads = (customFields: JsonObject) => CallFixture.parse({
  source, operation: 'get', input: { id: 'c-1' }, responses: [ok], expect: { ok: true, customFields },
});
const request = { method: 'POST', url: 'https://api.example.com/companies' };
const writes = (operation: string, input: JsonObject, withRequest = true) => CallFixture.parse({
  source, operation, input, ...(withRequest && { request }), responses: [ok], expect: { ok: true },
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
