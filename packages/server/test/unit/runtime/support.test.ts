import { expect, test } from 'vitest';
import { FieldDefinition } from '../../../src/model/fields.js';
import { capabilitiesOf, type Methods } from '../../../src/runtime/support.js';
import { features, field } from '../../samples/features.js';

const run = () => undefined;
const every: Methods = {
  list: run,
  get: run,
  create: run,
  update: run,
  delete: run,
  search: run,
  listDeleted: run,
  convert: run,
};
const definition = (key: string, unifiedField: string, readOnly: boolean) =>
  FieldDefinition.parse({
    objectType: 'deal',
    key,
    label: key,
    type: 'text',
    custom: false,
    unifiedField,
    required: false,
    readOnly,
  });

test('every method the connector has is an operation', () => {
  expect(capabilitiesOf(every, features(), []).operations).toEqual([
    'list',
    'get',
    'create',
    'update',
    'delete',
    'search',
    'list_deleted',
    'convert',
  ]);
  expect(capabilitiesOf({ get: run }, features(), []).operations).toEqual(['get']);
  expect(capabilitiesOf(undefined, features(), []).operations).toEqual([]);
});

test('a write is an operation only when some field can be written that way', () => {
  const only = (writable: 'create_only' | 'update_only' | 'never') =>
    capabilitiesOf({ create: run, update: run }, features({ fields: { name: field({ writable }) } }), []).operations;
  expect(only('create_only')).toEqual(['create']);
  expect(only('update_only')).toEqual(['update']);
  expect(only('never')).toEqual([]);
});

test('an update is an operation when only custom fields can be written by it', () => {
  const custom = (readOnly: boolean, unifiedField?: string) =>
    FieldDefinition.parse({
      objectType: 'deal',
      key: 'visible__c',
      label: 'Visible',
      type: 'text',
      custom: true,
      ...(unifiedField === undefined ? {} : { unifiedField }),
      required: false,
      readOnly,
    });
  const createOnly = { fields: { name: field({ writable: 'create_only' }) } } as const;
  const writes = (definitions: readonly FieldDefinition[], customFields = true) =>
    capabilitiesOf({ create: run, update: run }, features({ ...createOnly, customFields }), definitions).operations;
  expect(writes([custom(false)])).toEqual(['create', 'update']);
  expect(writes([custom(true)])).toEqual(['create']);
  expect(writes([custom(false, 'name')])).toEqual(['create']);
  expect(writes([custom(false)], false)).toEqual(['create']);
});

test('delete and search need their feature', () => {
  const { deletion: _deletion, ...kept } = features({ searchFields: [] });
  expect(capabilitiesOf({ delete: run, search: run }, kept, []).operations).toEqual([]);
});

test('a unified field the tenant made read-only cannot be written, cleared or required', () => {
  const made = capabilitiesOf(every, features(), [definition('deal_name', 'name', true)]);
  expect(made.fields['name']).toEqual({ readable: true, writable: 'never', requiredOnCreate: false, clearable: false });
  expect(made.fields['ownerId']).toEqual(field());
});

test('writes end when the tenant made every field read-only', () => {
  const definitions = [definition('deal_name', 'name', true), definition('owner', 'ownerId', true)];
  expect(capabilitiesOf({ get: run, create: run, update: run }, features(), definitions).operations).toEqual(['get']);
});

test('a unified field made of several fields can be written while one of them can', () => {
  const definitions = [definition('first', 'name', true), definition('second', 'name', false)];
  expect(capabilitiesOf(every, features(), definitions).fields).toEqual(features().fields);
});

test('a field written through another can be written while that one can, though what backs it on read cannot', () => {
  const through = features({ fields: { name: field(), ownerId: field({ writtenThrough: 'name' }) } });
  const definitions = [definition('owner', 'ownerId', true), definition('deal_name', 'name', false)];
  expect(capabilitiesOf(every, through, definitions).fields).toEqual({ name: field(), ownerId: field() });
});

test('a field written through another cannot be written once the tenant made that one read-only', () => {
  const through = features({ fields: { name: field(), ownerId: field({ writtenThrough: 'name' }) } });
  const made = capabilitiesOf(every, through, [definition('deal_name', 'name', true)]);
  expect(made.fields['ownerId']).toEqual({
    readable: true,
    writable: 'never',
    requiredOnCreate: false,
    clearable: false,
  });
});
