import type { FieldCapability } from '../../src/model/operations.js';
import type { Features } from '../../src/runtime/support.js';

/** The capability of a field that can be read, written at any time and emptied. `changes` replaces parts of it. */
export const field = (changes: Partial<FieldCapability> = {}): FieldCapability => ({
  readable: true,
  writable: 'always',
  requiredOnCreate: false,
  clearable: true,
  ...changes,
});

/** The features of an object that supports everything, with the fields `name` and `ownerId`. */
export const features = (changes: Partial<Features> = {}): Features => ({
  modifiedSince: 'reliable',
  searchFields: ['name'],
  searchConsistency: 'immediate',
  customFields: true,
  optimisticConcurrency: true,
  fields: { name: field({ requiredOnCreate: true, clearable: false }), ownerId: field() },
  deletion: 'recoverable',
  ...changes,
});
