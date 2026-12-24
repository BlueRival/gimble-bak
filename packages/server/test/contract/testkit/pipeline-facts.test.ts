import { Deal, type DealCreate, Pipeline } from '@gimble/server';
import type { CallContext, ConnectorVersion } from '@gimble/server/connector';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { runConnectorContract } from '../../../src/testkit/contract.js';
import type { CallFixture, Fixtures } from '../../../src/testkit/fixtures.js';
import { classify, httpConnector, httpVersionFixtures, noFields, source } from '../../testkit/http-connector.js';
import { features, field } from '../../testkit/mock-connector.js';

const VendorDeal = z.strictObject({ id: z.string(), name: z.string(), stage: z.string() });
const VendorPipeline = z.strictObject({ id: z.string(), stages: z.array(z.string()) });

const get = { method: 'GET' as const, retrySafe: true, auth: 'grant' as const };

/** Creates a deal in pipeline p-1 with one POST. */
async function createDeal({ http }: CallContext, { name, stageId }: DealCreate) {
  const request = { ...get, method: 'POST' as const, retrySafe: false, operation: 'deal.create' };
  const body = { kind: 'json' as const, value: { name, stage: stageId ?? 's-1' } };
  const got = await http.json({ ...request, url: 'https://api.example.com/deals', body }, VendorDeal, classify);
  if (!got.ok) return got;
  const { id, stage } = got.value.value;
  const deal = { id, name, pipelineId: 'p-1', stageId: stage, outcome: 'open', contactIds: [], status: 'active' };
  return { ok: true as const, value: Deal.parse({ ...deal, customFields: {} }) };
}

/** Lists every pipeline in one page. */
async function listPipelines({ http }: CallContext) {
  const request = { ...get, operation: 'pipeline.list', url: 'https://api.example.com/pipelines' };
  const got = await http.json(request, z.array(VendorPipeline), classify);
  if (!got.ok) return got;
  const stage = (id: string, order: number) => ({ id, name: id, order, outcome: 'open', status: 'active' });
  const pipelineOf = ({ id, stages }: z.infer<typeof VendorPipeline>) =>
    Pipeline.parse({ id, name: id, stages: stages.map(stage), isDefault: true, status: 'active' });
  return { ok: true as const, value: { items: got.value.value.map(pipelineOf) } };
}

const readOnly = { ...field(), writable: 'never' as const };
const dealFields = { name: field(), pipelineId: field(), stageId: field(), outcome: readOnly, status: readOnly };
const pipelineFields = { name: readOnly, stages: readOnly, isDefault: readOnly, status: readOnly };
const versionChanges: Partial<ConnectorVersion> = {
  features: {
    deal: features({ searchFields: [], customFields: false, fields: dealFields }),
    pipeline: features({ searchFields: [], customFields: false, fields: pipelineFields }),
  },
  objects: { deal: { create: createDeal }, pipeline: { list: listPipelines } },
};

const created = { status: 200, body: { id: 'd-1', name: 'Renewal', stage: 's-1' } };
const createCase = {
  source,
  operation: 'create',
  input: { name: 'Renewal', stageId: 's-1' },
  responses: [created],
  request: { method: 'POST', url: 'https://api.example.com/deals', body: { name: 'Renewal', stage: 's-1' } },
  expect: { ok: true },
} satisfies CallFixture;
const pipelines = { status: 200, body: [{ id: 'p-1', stages: ['s-1'] }] };
const listCase = { source, operation: 'list', input: {}, responses: [pipelines], expect: { ok: true } } as const;

const fixturesWith = (pipelineCalls: Readonly<Record<string, CallFixture>>): Fixtures => ({
  v1: {
    ...httpVersionFixtures,
    calls: { deal: { create: createCase }, pipeline: pipelineCalls },
    fields: { deal: noFields, pipeline: noFields },
  },
});

async function results(fixtures: Fixtures) {
  const report = await runConnectorContract({ connector: httpConnector(versionChanges), options: {}, fixtures });
  return report.filter(({ check }) => check === 'read' || check === 'request');
}

describe('the pipelines core reads before a deal write', () => {
  test('are answered from the pipeline list fixture, so the deal fixture holds only the deal requests', async () => {
    expect(await results(fixturesWith({ list: listCase }))).toEqual([
      { check: 'read', passed: true },
      { check: 'request', passed: true },
    ]);
  });

  test('name the pipeline list fixture when the version has none', async () => {
    const [read] = await results(fixturesWith({}));
    expect(read).toEqual({
      check: 'read',
      version: 'v1',
      objectType: 'deal',
      passed: false,
      message: 'Version "v1", deal case "create": No fixture answers the requests for v1/pipeline/list.json.',
    });
  });
});
