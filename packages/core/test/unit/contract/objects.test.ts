import { describe, expect, it } from 'vitest';
import { optionalFields, unifiedFields } from '../../../src/contract/objects.js';

describe('unifiedFields', () => {
  it('lists the fields of a record and leaves out what every record carries', () => {
    expect(unifiedFields('company')).toEqual([
      'name',
      'domain',
      'website',
      'industry',
      'description',
      'employeeCount',
      'annualRevenue',
      'parentCompanyId',
      'ownerId',
      'emails',
      'phones',
      'addresses',
      'status',
    ]);
  });

  it('lists the fields of an object without record metadata, such as a pipeline', () => {
    expect(unifiedFields('pipeline')).toEqual(['name', 'stages', 'isDefault', 'status']);
  });
});

describe('optionalFields', () => {
  it('lists the unified fields a record can be without, and none that every record carries', () => {
    expect(optionalFields('deal')).toEqual([
      'amount',
      'probability',
      'closeDate',
      'lostReason',
      'companyId',
      'ownerId',
      'source',
      'closedAt',
    ]);
  });

  it('leaves out a field every record of the type has, such as done of a task', () => {
    expect(optionalFields('task')).not.toContain('done');
    expect(optionalFields('task')).toContain('due');
  });
});
