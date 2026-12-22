import type { FeatureOf, FieldFeature, ObjectFeature } from '../../src/contract/connector.js';

/** The capability of a field that can be read, written at any time and emptied. `changes` replaces parts of it. */
export const field = (changes: Partial<FieldFeature> = {}): FieldFeature => ({
  readable: true,
  writable: 'always',
  requiredOnCreate: false,
  clearable: true,
  ...changes,
});

/** Features that fit every object type. A mock names only the fields its test uses. */
export type MockFeature = ObjectFeature &
  FeatureOf<'user'> &
  FeatureOf<'company'> &
  FeatureOf<'contact'> &
  FeatureOf<'lead'> &
  FeatureOf<'deal'> &
  FeatureOf<'pipeline'> &
  FeatureOf<'task'> &
  FeatureOf<'call'> &
  FeatureOf<'meeting'> &
  FeatureOf<'note'> &
  FeatureOf<'email'>;

/** The features of an object that supports everything, with the fields `name` and `ownerId`. */
export function features(changes: Partial<ObjectFeature> = {}): MockFeature {
  const given: ObjectFeature = {
    modifiedSince: 'reliable',
    searchFields: ['name'],
    searchConsistency: 'immediate',
    customFields: true,
    optimisticConcurrency: true,
    fields: { name: field({ requiredOnCreate: true, clearable: false }), ownerId: field() },
    deletion: 'recoverable',
    ...changes,
  };
  const mock: MockFeature = JSON.parse(JSON.stringify(given));
  return mock;
}
