import { describe, expect, test } from 'vitest';
import { fixtureConnector, withProbe } from '../../../src/testkit/fixture-connector.js';
import { connector, failed } from '../../testkit/mock-connector.js';

describe('fixtureConnector and withProbe', () => {
  test('leave the versions as they are when the version is not one of them', () => {
    const base = connector();
    const { versions } = base.configure({});
    expect(fixtureConnector(base, 'v9').configure({}).versions).toEqual(versions);
    const place = { version: 'v9', objectType: 'company', handler: 'get' } as const;
    expect(withProbe(base, place, failed).configure({})).toEqual(base.configure({}));
  });
});
