import { z } from 'zod';
import {
  type ConnectorVersion,
  type FieldCache,
  type FieldsContext,
  type ObjectFeatures,
  TenantSettings,
} from '../contract/connector.js';
import { fail, type Outcome } from '../contract/outcome.js';
import { Pipeline } from '../model/deals.js';
import { FieldDefinition } from '../model/fields.js';
import { type ObjectType, page } from '../model/operations.js';
import { type Cache, createCache } from './cache.js';
import type { Environment } from './environment.js';
import { received, reported } from './output.js';
import type { Site } from './report.js';
import { walkPages } from './pages.js';
import type { Origin } from './report.js';

export interface FactsSettings {
  readonly env: Environment;
  readonly origin: Origin;
  readonly ttlMs: number;
  /** The version of the connection. */
  readonly version: ConnectorVersion;
  /** Gives a context with credentials that are valid now. */
  readonly open: () => Promise<Outcome<FieldsContext>>;
}

/** What Trailboss looks up about one tenant and keeps for a while. */
export interface Facts {
  readonly definitions: Cache<ObjectType, readonly FieldDefinition[]>;
  /** What the connection supports, after the connector removed what its plan or permissions do not allow. */
  readonly features: Cache<'all', ObjectFeatures>;
  readonly pipelines: Cache<'all', readonly Pipeline[]>;
  /** The part of this that connectors use. */
  readonly fields: FieldCache;
}

const Definitions = z.array(FieldDefinition).readonly();
const Pipelines = page(Pipeline);

/** The failure for a list that never ends. */
export const endlessList = fail('internal', 'The list was stopped because its pages repeat or never end.');

export function createFacts({ env, origin, ttlMs, version, open }: FactsSettings): Facts {
  const settings = { ttlMs, clock: env.clock };
  const site = (operation: string): Site => ({ env, origin, operation });

  const definitions = createCache<ObjectType, readonly FieldDefinition[]>({
    ...settings,
    load: async (objectType) => {
      const ctx = await open();
      const listed = ctx.ok ? await version.fields.list(ctx.value, objectType) : ctx;
      return received(site('fields.list'), Definitions, listed);
    },
  });

  const tenant = createCache<'all', TenantSettings>({
    ...settings,
    load: async () => {
      const ctx = await open();
      const read = ctx.ok ? await version.fields.settings(ctx.value) : ctx;
      return received(site('fields.settings'), TenantSettings, read);
    },
  });

  const fields: FieldCache = {
    definitions: (objectType) => definitions.get(objectType),
    settings: () => tenant.get('all'),
  };

  const features = createCache<'all', ObjectFeatures>({
    ...settings,
    load: async () => {
      if (version.narrow === undefined) return { ok: true, value: version.features };
      const ctx = await open();
      const narrowed = ctx.ok ? await version.narrow({ ...ctx.value, fields }, version.features) : ctx;
      return narrowed.ok ? narrowed : reported(site('capabilities'), narrowed);
    },
  });

  const loadPipelines = async (cursor: string | undefined): Promise<Outcome<z.infer<typeof Pipelines>>> => {
    const ctx = await open();
    if (!ctx.ok) return reported(site('pipeline.list'), ctx);
    // A deal can be in an archived pipeline, so those count as known too.
    const query = { includeArchived: true, ...(cursor === undefined ? {} : { cursor }) };
    const listed = await version.objects.pipeline?.list?.({ ...ctx.value, fields }, query);
    return received(site('pipeline.list'), Pipelines, listed ?? { ok: true, value: { items: [] } });
  };

  const pipelines = createCache<'all', readonly Pipeline[]>({
    ...settings,
    load: async () => {
      const found: Pipeline[] = [];
      for await (const one of walkPages(loadPipelines, () => reported(site('pipeline.list'), endlessList))) {
        if (!one.ok) return one;
        found.push(one.value);
      }
      return { ok: true, value: found };
    },
  });

  return { definitions, features, pipelines, fields };
}

/**
 * Checks a call against a kept value. When a value kept from before refuses the call, it is loaded again, once,
 * because it may be out of date. Gives what `check` found.
 */
export async function recheck<K, T, Problem>(
  cache: Cache<K, T>,
  key: K,
  check: (value: T) => Problem | undefined,
): Promise<Outcome<Problem | undefined>> {
  const kept = cache.has(key);
  const first = await cache.get(key);
  if (!first.ok) return first;
  const problem = check(first.value);
  if (problem === undefined || !kept) return { ok: true, value: problem };
  cache.drop(key);
  const second = await cache.get(key);
  return second.ok ? { ok: true, value: check(second.value) } : second;
}
