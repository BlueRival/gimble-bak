import { FieldDefinition } from '../../src/model/fields.js';

/** A text field the tenant added to deals. `changes` replaces parts of it. */
export function definition(changes: object = {}): FieldDefinition {
  return FieldDefinition.parse({
    objectType: 'deal',
    key: 'tier',
    label: 'Tier',
    type: 'text',
    custom: true,
    required: false,
    readOnly: false,
    ...changes,
  });
}
