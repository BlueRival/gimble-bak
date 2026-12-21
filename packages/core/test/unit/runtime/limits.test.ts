import { expect, test } from 'vitest';
import type { LimitRule } from '../../../src/model/connection.js';
import { limitsFor } from '../../../src/runtime/limits.js';
import { keyConnection, oauthConnection } from '../../samples/connections.js';

const rate: LimitRule = { kind: 'rate', scope: 'tenant', limit: 100, windowMs: 10_000 };
const search: LimitRule = { ...rate, operations: ['contact.search'], limit: 4 };
const keys = (rules: readonly LimitRule[], connection = oauthConnection()) =>
  limitsFor(rules, connection, 'contact.search').map(({ key }) => key);

test('a rule with operations counts only those, next to the rules for every request', () => {
  const limitsOf = (operation: string) =>
    limitsFor([rate, search], oauthConnection(), operation).map(({ limit }) => limit);

  expect(limitsOf('contact.search')).toEqual([100, 4]);
  expect(limitsOf('contact.list')).toEqual([100]);
});

test('every rule counts apart from the others, and a daily quota is not waited for', () => {
  const rules: LimitRule[] = [
    rate,
    search,
    { ...rate, windowMs: 86_400_000 },
    { ...rate, scope: 'app' },
    { kind: 'concurrency', scope: 'tenant', limit: 5 },
    { kind: 'daily_quota', scope: 'tenant', limit: 1000 },
  ];

  expect(new Set(keys(rules)).size).toBe(5);
});

test.each([
  ['tenant', true, false],
  ['grant', false, true],
  ['app', true, true],
] as const)('what shares a count with scope %s', (scope, sameTenant, sameGrant) => {
  const rules: LimitRule[] = [{ ...rate, scope }];
  const otherGrant = oauthConnection({ authorizationId: 'authorization-number-0002' });
  const otherTenant = oauthConnection({ tenant: { tenantId: 't-2', attributes: {} } });

  expect(keys(rules, otherGrant)[0] === keys(rules)[0]).toBe(sameTenant);
  expect(keys(rules, otherTenant)[0] === keys(rules)[0]).toBe(sameGrant);
});

test('a rule with credential kinds counts only for connections that signed in with one of them', () => {
  const rules: LimitRule[] = [
    { ...rate, credentialKinds: ['oauth'], limit: 80 },
    { ...rate, credentialKinds: ['api_key'], limit: 20 },
    { kind: 'concurrency', scope: 'tenant', limit: 5 },
  ];
  const limitsOf = (connection = oauthConnection()) =>
    limitsFor(rules, connection, 'contact.list').map(({ limit }) => limit);

  expect(limitsOf()).toEqual([80, 5]);
  expect(limitsOf(keyConnection())).toEqual([20, 5]);
});
