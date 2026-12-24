import { Company } from '@gimble/server';
import type { CallContext, JsonObject } from '@gimble/server/connector';
import { describe, expect, test } from 'vitest';
import { runConnectorContract } from '../../../src/testkit/contract.js';
import { CallFixture, FieldsFixture } from '../../../src/testkit/fixtures.js';
import { classify, httpConnector, listCompanies, setup, source } from '../../testkit/http-connector.js';
import { companies } from '../../testkit/mock-connector.js';
import { z } from 'zod';

const Tiered = z.strictObject({ id: z.string(), name: z.string(), tier: z.string() });
const url = 'https://api.example.com/companies/c-1';

/** Gets company c-1 with its custom field `tier`. */
async function tieredGet({ http }: CallContext) {
  const request = { method: 'GET', url, operation: 'company.get', retrySafe: true, auth: 'grant' } as const;
  const got = await http.json(request, Tiered, classify);
  if (!got.ok) return got;
  const { id, name, tier } = got.value.value;
  const record = { id, name, emails: [], phones: [], addresses: [], status: 'active' };
  const customFields = { tier: { type: 'text', value: tier } };
  return { ok: true as const, value: Company.parse({ ...record, customFields }) };
}

const field = (key: string, type: string): JsonObject => ({
  objectType: 'company',
  key,
  label: key,
  type,
  custom: true,
  required: false,
  readOnly: true,
});
const fieldsOf = (definitions: readonly JsonObject[]) => ({
  company: FieldsFixture.parse({ source, responses: [{ status: 200, body: definitions }], definitions }),
});
const gold = { status: 200, body: { id: 'c-1', name: 'Example Ltd', tier: 'gold' } };
const read = (value: string, call: JsonObject = { operation: 'get', input: { id: 'c-1' }, responses: [gold] }) =>
  CallFixture.parse({ source, ...call, expect: { ok: true, customFields: { tier: { type: 'text', value } } } });
const tiered = httpConnector({ objects: { company: { ...companies(), get: tieredGet, list: listCompanies } } });

/** The report entries of check custom_fields that fail. */
async function customFaults(company: Readonly<Record<string, CallFixture>>, definitions = [field('tier', 'text')]) {
  const v1 = { calls: { company }, fields: fieldsOf(definitions), setup };
  const report = await runConnectorContract({ connector: tiered, options: {}, fixtures: { v1 } });
  return report.filter((entry) => entry.check === 'custom_fields' && !entry.passed);
}
const place = 'Version "v1", company case "get":';

describe('check custom_fields', () => {
  test('passes when the record has exactly the custom fields of the fixture', async () => {
    expect(await customFaults({ get: read('gold') })).toEqual([]);
  });

  test('fails when a custom field of the record differs from the fixture', async () => {
    const message =
      `${place} its custom fields should be {"tier":{"type":"text","value":"silver"}} and were ` +
      '{"tier":{"type":"text","value":"gold"}}.';
    expect(await customFaults({ get: read('silver') })).toEqual([
      { check: 'custom_fields', version: 'v1', objectType: 'company', passed: false, message },
    ]);
  });

  test('fails when the call returns no record to compare', async () => {
    const page = { status: 200, body: { items: [{ id: 'c-1', name: 'Example Ltd' }] } };
    const [fault] = await customFaults({ list: read('gold', { operation: 'list', responses: [page] }) });
    expect(fault?.passed === false && fault.message).toBe(
      'Version "v1", company case "list": its custom fields should be {"tier":{"type":"text","value":"gold"}} and ' +
        'it returned no record.',
    );
  });

  test('fails for the object when no call fixture returns a custom field type of its definitions', async () => {
    const message = 'Version "v1", company: no call fixture returns a custom field of type date.';
    expect(await customFaults({ get: read('gold') }, [field('tier', 'text'), field('due', 'date')])).toEqual([
      { check: 'custom_fields', version: 'v1', objectType: 'company', passed: false, message },
    ]);
  });
});
