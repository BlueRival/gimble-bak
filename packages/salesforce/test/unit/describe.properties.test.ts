// Property tests (checklist E11) for reading the fields a describe returns. The seed is fixed, so a run is the same
// every time.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { definitionOf } from '../../src/map/fields.js';
import { DescribedField } from '../../src/vendor/describe.js';

const runs = { seed: 20261221, numRuns: 300 };
const types = ['string', 'textarea', 'int', 'currency', 'percent', 'picklist', 'reference', 'id', 'address', 'blob'];
const entry = fc.record({ value: fc.string(), label: fc.option(fc.string()), active: fc.boolean() });
const described = fc.record({
  name: fc.string({ minLength: 1 }),
  label: fc.string(),
  type: fc.constantFrom(...types),
  custom: fc.boolean(),
  nillable: fc.boolean(),
  createable: fc.boolean(),
  updateable: fc.boolean(),
  defaultedOnCreate: fc.boolean(),
  length: fc.option(fc.integer({ min: -5, max: 300 })),
  scale: fc.option(fc.integer({ min: -5, max: 20 })),
  referenceTo: fc.option(fc.array(fc.constantFrom('Account', 'User', 'Asset', 'Lead'), { maxLength: 3 })),
  picklistValues: fc.option(fc.array(entry, { maxLength: 4 })),
  inlineHelpText: fc.option(fc.string()),
});

describe('definitionOf', () => {
  it('maps every field a describe can return to a valid definition, keyed by its name', async () => {
    await fc.assert(
      fc.property(described, (raw) => {
        const field = DescribedField.parse(raw);
        expect(definitionOf('company', field, {}).key).toBe(field.name);
      }),
      runs,
    );
  });
});
