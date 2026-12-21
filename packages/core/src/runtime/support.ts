import type { ObjectFeature } from '../contract/connector.js';
import type { FieldDefinition } from '../model/fields.js';
import type { FieldCapability, ObjectCapabilities, Operation } from '../model/operations.js';

/** What a connector declares for one object. The operations are not in it: they come from the methods it has. */
export type Features = ObjectFeature;

const methodOf = {
  list: 'list',
  get: 'get',
  create: 'create',
  update: 'update',
  delete: 'delete',
  search: 'search',
  list_deleted: 'listDeleted',
  convert: 'convert',
} as const satisfies Record<Operation, string>;

/**
 * The tenant's field definitions, or undefined before they are looked up: then what is supported is what some
 * definitions could allow, and the check with the definitions decides.
 */
export type Definitions = readonly FieldDefinition[] | undefined;

/** Which methods the handler of an object has. */
export type Methods = Readonly<Partial<Record<(typeof methodOf)[Operation], object>>>;

const operations: readonly Operation[] = [
  'list',
  'get',
  'create',
  'update',
  'delete',
  'search',
  'list_deleted',
  'convert',
];

/** Whether the field can be written by this operation. */
export function isWritable(field: FieldCapability | undefined, by: 'create' | 'update'): boolean {
  return field?.writable === 'always' || field?.writable === `${by}_only`;
}

/** Whether the tenant has, or may have, a custom field to write: not read-only, and backing no unified field. */
function hasWritableCustom({ customFields }: Features, definitions: Definitions): boolean {
  const writable = ({ readOnly, unifiedField }: FieldDefinition) => !readOnly && unifiedField === undefined;
  return customFields && (definitions === undefined || definitions.some(writable));
}

function hasFeature(operation: Operation, features: Features, definitions: Definitions): boolean {
  const { fields, deletion, searchFields } = features;
  switch (operation) {
    case 'create':
      return Object.values(fields).some((field) => isWritable(field, operation));
    case 'update':
      return (
        Object.values(fields).some((field) => isWritable(field, operation)) || hasWritableCustom(features, definitions)
      );
    case 'delete':
      return deletion !== undefined;
    case 'search':
      return searchFields.length > 0;
    default:
      return true;
  }
}

/**
 * Takes the right to write from each unified field that the tenant has made read-only: the field a write goes
 * through, which is the field itself unless its feature names another.
 */
function withReadOnly(
  fields: Features['fields'],
  definitions: readonly FieldDefinition[],
): ObjectCapabilities['fields'] {
  const writable = new Set(definitions.filter(({ readOnly }) => !readOnly).map(({ unifiedField }) => unifiedField));
  const readOnly = new Set(
    definitions.map(({ unifiedField }) => unifiedField).filter((name) => name !== undefined && !writable.has(name)),
  );
  return Object.fromEntries(
    Object.entries(fields).map(([name, { writtenThrough, ...field }]) => [
      name,
      readOnly.has(writtenThrough ?? name)
        ? { ...field, writable: 'never', requiredOnCreate: false, clearable: false }
        : field,
    ]),
  );
}

/** What a connection supports for one object, given the fields of its tenant. */
export function capabilitiesOf(
  methods: Methods | undefined,
  features: Features,
  definitions: Definitions,
): ObjectCapabilities {
  const open = { ...features, fields: withReadOnly(features.fields, definitions ?? []) };
  return {
    ...open,
    operations: operations.filter(
      (operation) => methods?.[methodOf[operation]] !== undefined && hasFeature(operation, open, definitions),
    ),
  };
}
