import { describe, expect, it, vi } from 'vitest';
import type { CallContext, ConnectorVersion, FieldsContext } from '../../../src/contract/connector.js';
import { fail, type Outcome } from '../../../src/contract/outcome.js';
import type { FieldDefinition } from '../../../src/model/fields.js';
import type { ListQuery } from '../../../src/model/operations.js';
import { createEnvironment } from '../../../src/runtime/environment.js';
import { createFacts, recheck } from '../../../src/runtime/facts.js';
import { createHttpClient } from '../../../src/runtime/http.js';
import { pipeline } from '../../samples/deals.js';
import { definition } from '../../samples/fields.js';
import { oauthConnection } from '../../samples/connections.js';
import { fakeClock } from '../../support/fake-clock.js';
import { mockFeatures, mockVersion } from '../../support/mock-connector.js';

const ttlMs = 600_000;

function setUp(changes: Partial<ConnectorVersion> = {}) {
  const clock = fakeClock();
  const env = createEnvironment({ clock });
  const origin = { connectorId: 'acme-crm', version: 'v2' };
  const { signal } = new AbortController();
  const { tenant, credentials } = oauthConnection();
  const http = createHttpClient({ env, origin, allowedHosts: [], signal });
  const open = vi.fn(
    async (): Promise<Outcome<FieldsContext>> => ({
      ok: true,
      value: { tenant, credentials, http, clock, logger: env.logger, signal },
    }),
  );
  const facts = createFacts({ env, origin, ttlMs, version: mockVersion(changes), open });
  return { clock, open, facts };
}

const listing = (...lists: readonly (readonly FieldDefinition[])[]) => {
  let calls = 0;
  return vi.fn(async (): Promise<Outcome<readonly FieldDefinition[]>> => {
    calls += 1;
    return { ok: true, value: lists[Math.min(calls, lists.length) - 1] ?? [] };
  });
};
const settings = async () => ({ ok: true, value: {} }) as const;

describe('facts about the tenant', () => {
  it('loads the fields of an object once, until their time is over', async () => {
    const list = listing([definition()]);
    const { clock, facts } = setUp({ fields: { list, settings } });
    expect(await facts.fields.definitions('deal')).toEqual({ ok: true, value: [definition()] });
    clock.advance(ttlMs - 1);
    await facts.fields.definitions('deal');
    expect(list).toHaveBeenCalledTimes(1);
    clock.advance(1);
    await facts.fields.definitions('deal');
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('refuses a field definition that breaks the model, and does not keep it', async () => {
    const wrong = { ...definition(), extra: 1 };
    const list = listing([wrong], [definition()]);
    const { facts } = setUp({ fields: { list, settings } });
    expect(await facts.fields.definitions('deal')).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
    expect(await facts.fields.definitions('deal')).toMatchObject({ ok: true });
  });

  it('asks the connector nothing when there are no credentials', async () => {
    const list = listing([]);
    const { open, facts } = setUp({ fields: { list, settings } });
    open.mockResolvedValue(fail('auth_required', 'Sign in again.'));
    expect(await facts.fields.definitions('deal')).toMatchObject({ error: { code: 'auth_required' } });
    expect(await facts.fields.settings()).toMatchObject({ error: { code: 'auth_required' } });
    expect(list).not.toHaveBeenCalled();
  });

  it('narrows the features once, with the settings of the tenant at hand', async () => {
    const narrow = vi.fn<NonNullable<ConnectorVersion['narrow']>>(async (ctx) => {
      const found = await ctx.fields.settings();
      return found.ok ? { ok: true, value: mockFeatures('deal') } : found;
    });
    const { facts } = setUp({ features: mockFeatures('deal', 'lead'), narrow });
    await facts.features.get('all');
    expect(await facts.features.get('all')).toEqual({ ok: true, value: mockFeatures('deal') });
    expect(narrow).toHaveBeenCalledTimes(1);
  });

  it('needs no credentials for features that are the same for every connection', async () => {
    const { open, facts } = setUp({ features: mockFeatures('deal') });
    expect(await facts.features.get('all')).toEqual({ ok: true, value: mockFeatures('deal') });
    expect(open).not.toHaveBeenCalled();
  });

  it('loads every page of the pipelines, the archived ones included', async () => {
    const list = vi.fn(async (_ctx: CallContext, { cursor }: ListQuery) => ({
      ok: true as const,
      value: cursor === undefined ? { items: [pipeline()], nextCursor: 'a' } : { items: [pipeline({ id: 'p-2' })] },
    }));
    const { facts } = setUp({ objects: { pipeline: { list } } });
    expect(await facts.pipelines.get('all')).toEqual({ ok: true, value: [pipeline(), pipeline({ id: 'p-2' })] });
    expect(list.mock.calls.map(([, query]) => query)).toEqual([
      { includeArchived: true },
      { includeArchived: true, cursor: 'a' },
    ]);
  });

  it('gives an error when the pages of the pipelines repeat', async () => {
    const list = async () => ({ ok: true, value: { items: [], nextCursor: 'a' } }) as const;
    const { facts } = setUp({ objects: { pipeline: { list } } });
    expect(await facts.pipelines.get('all')).toMatchObject({ ok: false, error: { code: 'internal' } });
  });
});

describe('recheck', () => {
  const problem = (definitions: readonly FieldDefinition[]) => (definitions.length === 0 ? 'missing' : undefined);

  it('looks again, once, before a kept value refuses a call', async () => {
    const list = listing([], [definition()]);
    const { facts } = setUp({ fields: { list, settings } });
    await facts.fields.definitions('deal');
    expect(await recheck(facts.definitions, 'deal', problem)).toEqual({ ok: true, value: undefined });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('refuses after exactly one reload when nothing has changed', async () => {
    const list = listing([]);
    const { facts } = setUp({ fields: { list, settings } });
    await facts.fields.definitions('deal');
    expect(await recheck(facts.definitions, 'deal', problem)).toEqual({ ok: true, value: 'missing' });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('does not load a second time what it has just loaded', async () => {
    const list = listing([]);
    const { facts } = setUp({ fields: { list, settings } });
    expect(await recheck(facts.definitions, 'deal', problem)).toEqual({ ok: true, value: 'missing' });
    expect(list).toHaveBeenCalledTimes(1);
  });
});
