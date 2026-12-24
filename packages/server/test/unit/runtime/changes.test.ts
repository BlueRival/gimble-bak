import { json } from '@gimble/server/testkit';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { WatchChanges } from '../../../src/contract/changes.js';
import { fail } from '../../../src/contract/outcome.js';
import { Instant } from '../../../src/model/primitives.js';
import { receiveChanges } from '../../../src/runtime/receive.js';
import { oauthConnection } from '../../samples/connections.js';
import { appChanges, updated, watchChanges, watched } from '../../support/mock-changes.js';
import { openCrm } from '../../support/open-crm.js';

const address = 'https://app.example.com/changes?from=crm';
const Started = z.object({ address: z.string(), secret: z.string(), objectTypes: z.string() });

type Parts = Parameters<typeof openCrm>[0];

/** A connection with one watch on companies, and the request that the CRM would send to it. */
async function watching(parts: Parts = {}) {
  const made = await openCrm({ objects: watched, changes: watchChanges(), ...parts });
  const started = await made.crm.changes.watch({ address, objectTypes: ['company'] });
  if (!started.ok) throw new Error(started.error.message);
  const asked = Started.parse(JSON.parse(made.web.sent[0]?.body ?? '{}'));
  const request = {
    method: 'POST',
    url: asked.address,
    headers: { 'X-Secret': asked.secret },
    body: new TextEncoder().encode('[]'),
  };
  const { connector, options } = made.input;
  const findWatch = vi.fn(async (id: string) => (id === started.value.watchId ? started.value.watch : undefined));
  return { ...made, started: started.value, asked, received: { connector, options, request, findWatch } };
}

const code = (error: string) => ({ ok: false, error: { code: error } });

describe('crm.changes.watch', () => {
  it('asks the CRM to call the address with the id of the watch, and does not show its secret', async () => {
    const { started, asked } = await watching();
    expect(asked.address).toBe(`${address}&watch=${started.watchId}`);
    expect(asked.objectTypes).toBe('company');
    expect(asked.secret).toHaveLength(43);
    expect(Object.keys(started).sort()).toEqual(['watch', 'watchId']);
  });

  it('gives the steps that a person must take at the CRM', async () => {
    const steps = [{ text: 'Make a workflow.', values: [{ label: 'Address', value: address }] }];
    const start: WatchChanges['start'] = async () => ({ ok: true, value: { attributes: {}, steps } });
    const { crm } = await openCrm({ objects: watched, changes: { ...watchChanges(), start } });
    const started = await crm.changes.watch({ address, objectTypes: ['company'] });
    expect(started).toMatchObject({ ok: true, value: { steps } });
  });

  it('refuses an address without https, no object types, and objects it cannot report', async () => {
    const { crm, web } = await openCrm({ objects: watched, changes: watchChanges() });
    const watch = async (changes: object) => crm.changes.watch({ address, objectTypes: ['company'], ...changes });
    expect(await watch({ address: 'http://app.example.com' })).toMatchObject(code('validation_failed'));
    expect(await watch({ objectTypes: [] })).toMatchObject(code('validation_failed'));
    // The connector reports changes of deals, but this version has no deals.
    expect(await watch({ objectTypes: ['company', 'deal'] })).toMatchObject(code('unsupported'));
    expect(web.sent).toEqual([]);
  });

  it('is unsupported when the connector reports no changes', async () => {
    const { crm } = await openCrm({ objects: watched });
    const refused = await crm.changes.watch({ address, objectTypes: ['company'] });
    expect(refused).toMatchObject({ error: { code: 'unsupported', operation: 'changes.watch' } });
  });

  it('starts the new watch before it stops the one it replaces', async () => {
    const { crm, web, started } = await watching();
    const next = await crm.changes.watch({ address, objectTypes: ['company'], replaces: started.watch });
    expect(next.ok).toBe(true);
    expect(web.sent.map(({ method }) => method)).toEqual(['POST', 'POST', 'DELETE']);
  });

  it('keeps the old watch when the new one cannot start', async () => {
    let calls = 0;
    const answer = () => json((calls += 1) === 1 ? 200 : 400, {});
    const { crm, web, started } = await watching({ answer });
    const next = await crm.changes.watch({ address, objectTypes: ['company'], replaces: started.watch });
    expect(next).toMatchObject(code('rejected'));
    expect(web.sent).toHaveLength(2);
  });

  it('gives the new watch when the old one cannot be stopped, and tells the operator', async () => {
    const onDiagnostic = vi.fn();
    const stop = async () => fail('unavailable', 'It stays.');
    const changes = { ...watchChanges(), stop };
    const { crm, started } = await watching({ changes, hooks: { onDiagnostic } });
    const next = await crm.changes.watch({ address, objectTypes: ['company'], replaces: started.watch });
    expect(next.ok).toBe(true);
    expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({ operation: 'changes.stop' }));
  });

  it('says when the CRM ends the watch', async () => {
    const endsAt = Instant.parse('2026-01-08T00:00:00Z');
    const start = async () => ({ ok: true as const, value: { endsAt, attributes: {} } });
    const { crm } = await openCrm({ objects: watched, changes: { ...watchChanges(), start } });
    expect(await crm.changes.watch({ address, objectTypes: ['company'] })).toMatchObject({ value: { endsAt } });
  });

  it('gives the error of a connection that cannot be used', async () => {
    const refresh = async () => fail('auth_required', 'Sign in again.');
    const expired = { kind: 'oauth', accessToken: 'a', refreshToken: 'r', attributes: {} };
    const data = oauthConnection({ credentials: { ...expired, accessTokenExpiresAt: '2025-01-01T00:00:00Z' } });
    const signedOut = await openCrm({ objects: watched, changes: watchChanges(), auth: { refresh }, data });
    const narrow = async () => fail('unavailable', 'The plan cannot be read.');
    const unread = await openCrm({ objects: watched, changes: watchChanges(), version: { narrow } });
    const watch = { address, objectTypes: ['company'] } as const;
    expect(await signedOut.crm.changes.watch(watch)).toMatchObject(code('auth_required'));
    expect(await unread.crm.changes.watch(watch)).toMatchObject(code('unavailable'));
  });

  it('refuses to replace the watch of another account, before it sends anything', async () => {
    const { started } = await watching();
    const other = oauthConnection({ tenant: { tenantId: 't-2', attributes: {} } });
    const { crm, web } = await openCrm({ objects: watched, changes: watchChanges(), data: other });
    const next = await crm.changes.watch({ address, objectTypes: ['company'], replaces: started.watch });
    expect(next).toMatchObject(code('validation_failed'));
    expect(web.sent).toEqual([]);
  });
});

describe('crm.changes.stop', () => {
  it('ends the watch at the CRM, and succeeds when it was gone already', async () => {
    let status = 200;
    const { crm, web, started } = await watching({ answer: () => json(status, {}) });
    expect(await crm.changes.stop({ watch: started.watch })).toEqual({ ok: true, value: undefined });
    expect(web.sent.at(-1)).toMatchObject({ method: 'DELETE', url: new URL('https://api.example.com/hooks/h-1') });
    status = 404;
    expect(await crm.changes.stop({ watch: started.watch })).toEqual({ ok: true, value: undefined });
  });

  it('refuses what is not a saved watch, and any watch when the connector reports no changes', async () => {
    const { crm, started } = await watching();
    expect(await crm.changes.stop({ watch: 'abc' })).toMatchObject(code('validation_failed'));
    const { crm: without } = await openCrm({ objects: watched });
    expect(await without.changes.stop({ watch: started.watch })).toMatchObject(code('unsupported'));
  });
});

describe('capabilities', () => {
  it('lists the changes of the objects the connection has, and leaves them out when there are none', async () => {
    const { crm } = await openCrm({ objects: watched, changes: watchChanges() });
    const changes = { company: ['created', 'updated'], contact: ['deleted'] };
    expect(await crm.capabilities()).toMatchObject({ ok: true, value: { changes } });
    const without = await (await openCrm({ objects: watched })).crm.capabilities();
    expect(without.ok && 'changes' in without.value).toBe(false);
  });
});

describe('receiveChanges', () => {
  it('gives the changes with the account of the watch, each one once', async () => {
    const changes = watchChanges([updated, { ...updated, id: '8' }, { ...updated, at: '2026-01-01T00:00:00Z' }]);
    const { received } = await watching({ changes });
    const value = [
      { ...updated, id: '8', tenantId: 't-1' },
      { ...updated, at: '2026-01-01T00:00:00Z', tenantId: 't-1' },
    ];
    expect(await receiveChanges(received)).toEqual({ ok: true, value });
  });

  it('leaves out the changes of objects that the watch is not for', async () => {
    const { received } = await watching({ changes: watchChanges([{ ...updated, objectType: 'contact' }, updated]) });
    expect(await receiveChanges(received)).toEqual({ ok: true, value: [{ ...updated, tenantId: 't-1' }] });
  });

  it('refuses a request with a wrong secret, for an unknown watch, or for none', async () => {
    const { received } = await watching();
    const { request } = received;
    const forged = [
      { ...request, headers: { 'x-secret': 'guess' } },
      { ...request, headers: { 'x-secret': undefined } },
      { ...request, url: 'https://app.example.com/changes?watch=other' },
      { ...request, url: 'https://app.example.com/changes' },
    ];
    for (const one of forged) {
      const refused = await receiveChanges({ ...received, request: one });
      expect(refused).toMatchObject({ error: { code: 'permission_denied', operation: 'changes.receive' } });
    }
  });

  it('refuses the saved watch of another id', async () => {
    const { received, started } = await watching();
    const request = { ...received.request, url: 'https://app.example.com/changes?watch=other' };
    const refused = await receiveChanges({ ...received, request, findWatch: async () => started.watch });
    expect(refused).toMatchObject(code('permission_denied'));
  });

  it('refuses a request that names another account than its watch', async () => {
    const { received } = await watching({ changes: watchChanges([{ ...updated, tenantId: 't-2' }]) });
    expect(await receiveChanges(received)).toMatchObject(code('permission_denied'));
  });

  it('answers with an error, and never throws, when the application cannot look up the watch', async () => {
    const { received } = await watching();
    const findWatch = async () => {
      throw new Error('The database is down.');
    };
    const failed = await receiveChanges({ ...received, findWatch });
    expect(failed).toMatchObject({ error: { code: 'unavailable', retryable: true } });
  });

  it('answers with an error for an address, a body or a change that cannot be read', async () => {
    const { received } = await watching();
    const { request } = received;
    const badUrl = await receiveChanges({ ...received, request: { ...request, url: '/changes' } });
    expect(badUrl).toMatchObject(code('validation_failed'));
    const body = new Uint8Array([0xff, 0xfe]);
    expect(await receiveChanges({ ...received, request: { ...request, body } })).toMatchObject(
      code('response_invalid'),
    );
    const merged = await watching({ changes: watchChanges([{ ...updated, change: 'merged' }]) });
    expect(await receiveChanges(merged.received)).toMatchObject(code('response_invalid'));
  });

  it('gives the changes of several accounts when the application proves the request, without a watch', async () => {
    const changes = [
      { ...updated, tenantId: 't-1' },
      { ...updated, tenantId: 't-2' },
    ];
    const { received } = await watching();
    const { connector } = (await openCrm({ objects: watched, changes: appChanges(changes) })).input;
    const request = { ...received.request, headers: { 'x-secret': ['app'] } };
    const findWatch = vi.fn(async () => undefined);
    expect(await receiveChanges({ ...received, connector, request, findWatch })).toEqual({ ok: true, value: changes });
    expect(findWatch).not.toHaveBeenCalled();
  });

  it('sends nothing to watch when the changes of the application are set up at the CRM', async () => {
    const { crm, web } = await openCrm({ objects: watched, changes: appChanges([]) });
    const started = await crm.changes.watch({ address, objectTypes: ['company'] });
    const stopped = started.ok ? await crm.changes.stop({ watch: started.value.watch }) : started;
    expect(stopped).toEqual({ ok: true, value: undefined });
    expect(web.sent).toEqual([]);
  });

  it('refuses every request when the connector reports no changes', async () => {
    const { received } = await watching();
    const { connector } = (await openCrm({ objects: watched })).input;
    expect(await receiveChanges({ ...received, connector })).toMatchObject(code('unsupported'));
  });
});
