import { describe, expect, it } from 'vitest';
import { unifiedFields } from '../../../src/contract/objects.js';

describe('unifiedFields', () => {
  it('lists the fields of a record and leaves out what every record carries', () => {
    expect(unifiedFields('company')).toEqual([
      'name', 'domain', 'website', 'industry', 'description', 'employeeCount', 'annualRevenue', 'parentCompanyId',
      'ownerId', 'emails', 'phones', 'addresses', 'status',
    ]);
  });

  it('lists the fields of an object without record metadata, such as a pipeline', () => {
    expect(unifiedFields('pipeline')).toEqual(['name', 'stages', 'isDefault', 'status']);
  });
});
