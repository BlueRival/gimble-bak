// Compiled, never run: it fails the type check when two parts of the connector contract stop agreeing.
import type { ConnectorManifest, ObjectFeatures, SetupPlan } from '../../src/connector.js';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;

/** A manifest can declare exactly the ways to sign in that setup can run. */
export type GrantsMatchPlans = Assert<Equal<ConnectorManifest['grantTypes'][number], SetupPlan['kind']>>;

const field = { readable: true, writable: 'always', requiredOnCreate: false, clearable: true } as const;
const note = {
  modifiedSince: 'reliable',
  searchFields: [],
  customFields: false,
  optimisticConcurrency: false,
} as const;
const noteFields = { subject: field, body: field, bodyHtml: field, ownerId: field, links: field };

export const features: ObjectFeatures = { note: { ...note, fields: noteFields } };

// @ts-expect-error The features name every unified field of the object: `links` is missing.
export const missingField: ObjectFeatures = { note: { ...note, fields: { ...noteFields, links: undefined } } };

export const misspelled: ObjectFeatures = {
  // @ts-expect-error Only unified fields of the object are named: `bodyHTML` is not one.
  note: { ...note, fields: { subject: field, body: field, bodyHTML: field, ownerId: field, links: field } },
};

export const wrongBacking: ObjectFeatures = {
  // @ts-expect-error `writtenThrough` names a unified field of the same object.
  note: { ...note, fields: { ...noteFields, body: { ...field, writtenThrough: 'text' } } },
};
