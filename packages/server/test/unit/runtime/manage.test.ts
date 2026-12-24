import { describe, expect, it, vi } from 'vitest';
import { fail } from '../../../src/contract/outcome.js';
import type { LimitRule } from '../../../src/model/connection.js';
import { renew, type Target } from '../../../src/runtime/connect.js';
import { change, inspect, revoke } from '../../../src/runtime/manage.js';
import { saveConnection } from '../../../src/runtime/saved.js';
import { oauthConnection } from '../../samples/connections.js';
import { mockConnector, mockVersion } from '../../support/mock-connector.js';
import { json, mockFetch } from '@gimble/server/testkit';

const slow: LimitRule = { kind: 'rate', scope: 'tenant', limit: 1, windowMs: 1000 };
const fast: LimitRule = { kind: 'rate', scope: 'tenant', limit: 100, windowMs: 1000 };
const versions = { v2: mockVersion(), v3: mockVersion() };
const target: Target = { connector: mockConnector({ versions, manifest: { limits: [fast] } }), options: {} };
const connection = saveConnection(oauthConnection());

describe('inspect', () => {
  it('shows the version, the account and the limits, and no credentials', () => {
    const summary = { connectorId: 'acme-crm', connectorVersion: 'v2', tenantId: 't-1', tenantName: 'Example Ltd' };
    expect(inspect({ ...target, connection })).toEqual({ ok: true, value: { ...summary, limits: [fast] } });
  });

  it('refuses a value that is not a saved connection', () => {
    const refused = { code: 'validation_failed', operation: 'inspect', reference: expect.any(String) };
    expect(inspect({ ...target, connection: 'abc' })).toMatchObject({ ok: false, error: refused });
  });
});

describe('change', () => {
  const summaryAfter = (changes: object) => {
    const changed = change({ ...target, connection, ...changes });
    return changed.ok ? inspect({ ...target, connection: changed.value }) : changed;
  };

  it('moves the connection to another version and keeps the rest', () => {
    const changed = change({ ...target, connection, version: 'v3' });
    expect(changed).toEqual({ ok: true, value: saveConnection(oauthConnection({ connectorVersion: 'v3' })) });
  });

  it('sets limits of its own, which a later change of version keeps', () => {
    const limited = change({ ...target, connection, limits: [slow] });
    const moved = summaryAfter({ connection: limited.ok ? limited.value : '', version: 'v3' });
    expect(moved).toMatchObject({ ok: true, value: { connectorVersion: 'v3', limits: [slow] } });
  });

  it('refuses a version the connector does not have and limits that are not valid', () => {
    const missing = summaryAfter({ version: 'constructor' });
    expect(missing).toMatchObject({ error: { code: 'validation_failed', operation: 'change' } });
    const wrong = summaryAfter({ limits: [slow, { ...slow, limit: 0 }] });
    expect(wrong).toMatchObject({ error: { code: 'validation_failed', issues: [{ path: 'limits.1.limit' }] } });
    expect(summaryAfter({ connection: 'abc' })).toMatchObject({ error: { code: 'validation_failed' } });
  });
});

describe('renew', () => {
  it('refuses a value that is not a saved connection, and saves nothing', async () => {
    const update = vi.fn();
    const got = await renew({ ...target, connection: 'abc', update });
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', operation: 'renew' } });
    expect(update).not.toHaveBeenCalled();
  });
});

describe('revoke', () => {
  const { auth } = mockConnector().configure({});

  it('ends the sign-in with a request that does not carry the grant', async () => {
    const web = mockFetch(() => json(200, {}));
    const request = { operation: 'revoke', method: 'POST', retrySafe: true, auth: 'none' } as const;
    const connector = mockConnector({
      auth: {
        ...auth,
        revoke: async ({ http }, credentials) => {
          const token = credentials.kind === 'oauth' ? credentials.accessToken : '';
          const url = `https://api.example.com/revoke/${token}`;
          const sent = await http.text({ ...request, url }, () => ({ kind: 'ok' }));
          return sent.ok ? { ok: true, value: undefined } : sent;
        },
      },
    });
    expect(await revoke({ connector, options: {}, fetch: web.fetch, connection })).toEqual({ ok: true });
    expect(web.sent.map(({ url }) => String(url))).toEqual(['https://api.example.com/revoke/access-0']);
  });

  it('tells the application and the operator when the CRM refuses', async () => {
    const refuse = async () => ({ ...fail('rejected', 'The CRM refused.'), diagnostic: { code: 'E1' } });
    const connector = mockConnector({ auth: { ...auth, revoke: refuse } });
    const onDiagnostic = vi.fn();
    const refused = await revoke({ connector, options: {}, connection, hooks: { onDiagnostic } });
    expect(refused).toMatchObject({ ok: false, error: { code: 'rejected', operation: 'revoke' } });
    expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({ vendorCode: 'E1', version: 'v2' }));
  });

  it('is unsupported when the CRM has no way to do it', async () => {
    expect(await revoke({ ...target, connection })).toMatchObject({ error: { code: 'unsupported' } });
    expect(await revoke({ ...target, connection: 'abc' })).toMatchObject({ error: { code: 'validation_failed' } });
  });
});
