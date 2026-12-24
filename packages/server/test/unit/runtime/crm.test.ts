import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { ObjectHandlers } from '../../../src/contract/connector.js';
import { fail } from '../../../src/contract/outcome.js';
import { connect } from '../../../src/runtime/connect.js';
import { createLimiter } from '../../../src/runtime/limiter.js';
import { oauthConnection } from '../../samples/connections.js';
import { deal } from '../../samples/deals.js';
import { features } from '../../samples/features.js';
import { definition } from '../../samples/fields.js';
import { fakeClock } from '@gimble/server/testkit';
import { mockVersion } from '../../support/mock-connector.js';
import { connectInput, openCrm } from '../../support/open-crm.js';

const request = {
  operation: 'deal.get',
  method: 'GET',
  url: 'https://api.example.com/deals',
  retrySafe: true,
  auth: 'grant',
} as const;

/** Deals that are read over HTTP. */
const online = {
  deal: {
    get: async (ctx) => {
      const answer = await ctx.http.json(request, z.object({}), () => ({ kind: 'ok' }));
      return answer.ok ? { ok: true, value: deal() } : answer;
    },
  },
} satisfies ObjectHandlers;

describe('connect', () => {
  it('sends nothing and saves nothing', async () => {
    const { web, store } = await openCrm({ objects: online });
    expect(web.sent).toEqual([]);
    expect(store.updates()).toBe(0);
  });

  it('refuses what is not a saved connection of this connector', async () => {
    const { input } = connectInput();
    const foreign = connectInput({ data: oauthConnection({ connectorId: 'other-crm' }) }).input.connection;
    const cut = input.connection.slice(0, -5);
    for (const connection of ['', 'nonsense', cut, foreign]) {
      const refused = await connect({ ...input, connection, connectionId: 'c-7' });
      const error = { code: 'validation_failed', operation: 'connect', connectionId: 'c-7' };
      expect(refused).toMatchObject({ error });
    }
  });

  it('refuses a version that the connector does not have', async () => {
    const { input } = connectInput({ data: oauthConnection({ connectorVersion: 'toString' }) });
    expect(await connect(input)).toMatchObject({ error: { code: 'validation_failed' } });
  });
});

describe('a Crm', () => {
  it('lists the fields of one object, and looks them up again when told to', async () => {
    const list = vi.fn(async () => ({ ok: true as const, value: { items: [definition()] } }));
    const fields = { list, settings: async () => ({ ok: true as const, value: {} }) };
    const { crm } = await openCrm({ objects: online, version: { fields } });
    expect(await crm.fields.list('deal')).toEqual({ ok: true, value: [definition()] });
    const missing = await crm.fields.list('contact');
    expect(missing).toMatchObject({ error: { code: 'unsupported', operation: 'fields.list' } });
    await crm.fields.list('deal');
    expect(list).toHaveBeenCalledTimes(1);
    crm.fields.refresh('deal');
    await crm.fields.list('deal');
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('reads field definitions page by page, and stops at pages that repeat', async () => {
    let last: string | undefined = 'p2';
    const list = vi.fn(async (_ctx: object, _type: string, cursor?: string) => {
      const items = [definition({ key: cursor ?? 'first' })];
      return {
        ok: true as const,
        value: { items, ...((cursor === undefined ? 'p2' : last) === undefined ? {} : { nextCursor: 'p2' }) },
      };
    });
    const fields = { list, settings: async () => ({ ok: true as const, value: {} }) };
    const { crm } = await openCrm({ objects: online, version: { fields } });
    expect(await crm.fields.list('deal')).toMatchObject({ error: { code: 'internal', operation: 'fields.list' } });
    expect(list.mock.calls.map(([, , cursor]) => cursor)).toEqual([undefined, 'p2']);
    last = undefined;
    crm.fields.refresh('deal');
    const both = [definition({ key: 'first' }), definition({ key: 'p2' })];
    expect(await crm.fields.list('deal')).toEqual({ ok: true, value: both });
  });

  it('tells what works, and only for the objects the tenant has', async () => {
    const version = { narrow: async () => ({ ok: true as const, value: { deal: features() } }) };
    const { crm } = await openCrm({ objects: { ...online, contact: {} }, version });
    const found = await crm.capabilities();
    expect(found.ok && Object.keys(found.value.objects)).toEqual(['deal']);
    expect(found).toMatchObject({ value: { objects: { deal: { operations: ['get'] } } } });
  });

  it('sends the calls of each object to the handler of that object', async () => {
    const types = [
      ['user', 'users'],
      ['company', 'companies'],
      ['contact', 'contacts'],
      ['lead', 'leads'],
      ['deal', 'deals'],
      ['pipeline', 'pipelines'],
      ['task', 'tasks'],
      ['call', 'calls'],
      ['meeting', 'meetings'],
      ['note', 'notes'],
      ['email', 'emails'],
    ] as const;
    const called: string[] = [];
    const get = (objectType: string) => async () => {
      called.push(objectType);
      return fail('not_found', 'There is no such record.');
    };
    const objects = Object.fromEntries(types.map(([objectType]) => [objectType, { get: get(objectType) }]));
    const { crm } = await openCrm({ objects });
    for (const [objectType, name] of types) {
      const answer = await crm[name].get('x-1');
      expect(answer).toMatchObject({ error: { code: 'not_found', operation: `${objectType}.get` } });
    }
    expect(called).toEqual(types.map(([objectType]) => objectType));
  });

  it('tells the quota that the CRM told last', async () => {
    const quota = { rule: 'daily_quota', remaining: 500 } as const;
    const get: typeof online.deal.get = async (ctx) => {
      await ctx.http.text(request, () => ({ kind: 'ok', quota }));
      return { ok: true, value: deal() };
    };
    const { crm } = await openCrm({ objects: { deal: { get } } });
    expect(await crm.limits()).toEqual({ ok: true, value: [] });
    await crm.deals.get('d-1');
    expect(await crm.limits()).toEqual({ ok: true, value: [quota] });
  });

  it('gives the failure when the fields cannot be looked up', async () => {
    const fields = {
      list: async () => fail('unavailable', 'Try again later.', { retryable: true }),
      settings: async () => ({ ok: true as const, value: {} }),
    };
    const { crm } = await openCrm({ objects: online, version: { fields } });
    expect(await crm.capabilities()).toMatchObject({ error: { code: 'unavailable', operation: 'capabilities' } });
  });

  it('does nothing once it is closed', async () => {
    const { crm, web } = await openCrm({ objects: online });
    const closing = crm.close();
    expect(crm.close()).toBe(closing);
    await closing;
    crm.fields.refresh('deal');
    const answers = [await crm.deals.get('d-1'), await crm.fields.list('deal'), await crm.capabilities()];
    for (const answer of [...answers, await crm.limits()]) expect(answer).toMatchObject({ error: { code: 'aborted' } });
    expect(web.sent).toEqual([]);
  });

  it('keeps nothing for the next handle', async () => {
    const list = vi.fn(async () => ({ ok: true as const, value: { items: [definition()] } }));
    const fields = { list, settings: async () => ({ ok: true as const, value: {} }) };
    const { crm, input } = await openCrm({ objects: online, version: { fields } });
    await crm.fields.list('deal');
    await crm.close();
    const next = await connect(input);
    if (next.ok) await next.value.fields.list('deal');
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('runs two versions side by side, each with its own adapter', async () => {
    const named = (name: string) =>
      mockVersion({
        features: { deal: features() },
        objects: { deal: { get: async () => ({ ok: true, value: deal({ name }) }) } },
      });
    const versions = { v1: named('from v1'), v2: named('from v2') };
    const old = await openCrm({ versions, data: oauthConnection({ connectorVersion: 'v1' }) });
    const current = await openCrm({ versions });
    expect(await old.crm.deals.get('d-1')).toMatchObject({ value: { name: 'from v1' } });
    expect(await current.crm.deals.get('d-1')).toMatchObject({ value: { name: 'from v2' } });
  });

  it('counts requests together with the handles that share its limiter, and with no other', async () => {
    const clock = fakeClock();
    const limiter = createLimiter({ clock });
    const limits = [{ kind: 'rate' as const, scope: 'tenant' as const, limit: 1, windowMs: 5_000 }];
    const parts = { objects: online, manifest: { limits }, clock };
    const first = await openCrm({ ...parts, limiter });
    const second = await openCrm({ ...parts, limiter });
    const apart = await openCrm(parts);
    expect(await first.crm.deals.get('d-1')).toMatchObject({ ok: true });
    expect(await apart.crm.deals.get('d-1')).toMatchObject({ ok: true });
    const waiting = second.crm.deals.get('d-1');
    await clock.whenSleeping(5_000);
    expect(second.web.sent).toEqual([]);
    clock.advance(5_000);
    expect(await waiting).toMatchObject({ ok: true });
  });
});
