import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { fixturesOf, loadFixtures } from '../../../src/testkit/fixtures.js';

const source = 'https://developer.example.com/docs/contacts';
const response = { status: 200, body: { id: '1' } };
const call = { source, operation: 'get', input: { id: '1' }, responses: [response], expect: { ok: true } };
const notFound = { ok: false, code: 'not_found', retryable: false };
const failure = { ...call, responses: [{ status: 404, body: 'Not found' }], expect: notFound };
const definition = {
  objectType: 'contact',
  key: 'tier',
  label: 'Tier',
  type: 'text',
  custom: true,
  required: false,
  readOnly: false,
};

/** The faults of a set of files, one string, so one pattern can check their order. */
function faultsOf(files: Readonly<Record<string, string | object>>): string {
  const texts = Object.fromEntries(
    Object.entries(files).map(([file, content]) => [
      file,
      typeof content === 'string' ? content : JSON.stringify(content),
    ]),
  );
  const result = fixturesOf(texts);
  return result.ok ? '' : result.faults.join('\n');
}

describe('fixturesOf', () => {
  test('gathers calls, field definitions, settings, capabilities and setup of every version into one value', () => {
    const capabilities = { source, responses: [response], capabilities: { objects: {} } };
    const setup = { source, inputs: { domain: 'example' }, account: 't-2', responses: [response] };
    const result = fixturesOf({
      'v1/contact/get.json': JSON.stringify(call),
      'v1/contact/missing.json': JSON.stringify(failure),
      'v1/fields/contact.json': JSON.stringify({ source, responses: [response], definitions: [definition] }),
      'v1/settings.json': JSON.stringify({ source, responses: [response], settings: { defaultCurrency: 'USD' } }),
      'v1/setup.json': JSON.stringify(setup),
      'v1/capabilities.json': JSON.stringify(capabilities),
      'v2/contact/get.json': JSON.stringify(call),
    });
    const fields = { source, responses: [response], definitions: [definition] };
    const settings = { source, responses: [response], settings: { defaultCurrency: 'USD' } };
    expect(result).toEqual({
      ok: true,
      fixtures: {
        v1: {
          calls: { contact: { get: call, missing: failure } },
          fields: { contact: fields },
          settings,
          capabilities,
          setup,
        },
        v2: { calls: { contact: { get: call } }, fields: {} },
      },
    });
  });

  test('names every file that fails its format, in path order, with the place in the file', () => {
    const { source: _gone, ...noSource } = call;
    const colour = { ...definition, type: 'colour' };
    const fields = { source, responses: [response], definitions: [colour] };
    expect(faultsOf({ 'v1/fields/contact.json': fields, 'v1/contact/get.json': noSource })).toMatch(
      /^v1\/contact\/get\.json at "source"[^\n]*\nv1\/fields\/contact\.json at "definitions\.0\.type"/u,
    );
  });

  test('checks a capabilities file against the capabilities format', () => {
    const capabilities = { source, responses: [response], capabilities: { objects: { contract: {} } } };
    const fault = /^v1\/capabilities\.json at "capabilities\.objects/u;
    expect(faultsOf({ 'v1/capabilities.json': capabilities })).toMatch(fault);
  });

  test('reads a changes file, and checks the time of each request', () => {
    const request = { method: 'POST', url: 'https://app.example.com/changes', headers: {}, body: '[]' };
    const received = { at: '2026-01-01T00:00:00Z', request, changes: [] };
    const changes = { source, received: [received] };
    const read = fixturesOf({ 'v1/changes.json': JSON.stringify(changes) });
    expect(read).toEqual({ ok: true, fixtures: { v1: { calls: {}, fields: {}, changes } } });
    const wrong = { source, received: [{ ...received, at: 'today' }] };
    expect(faultsOf({ 'v1/changes.json': wrong })).toMatch(/^v1\/changes\.json at "received\.0\.at"/u);
  });

  test('names a file that is not JSON', () => {
    expect(faultsOf({ 'v1/contact/get.json': '{ "source": ' })).toMatch(/^v1\/contact\/get\.json is not JSON/u);
  });

  test('names a file outside the layout: an unknown object, a wrong depth, or not .json', () => {
    expect(
      faultsOf({ 'v1/contract/get.json': call, 'v1/contact/old/get.json': call, 'v1/contact/notes.txt': 'notes' }),
    ).toMatch(/^v1\/contact\/notes\.txt[^\n]*\nv1\/contact\/old\/get\.json[^\n]*\nv1\/contract\/get\.json/u);
  });

  test('refuses a key the format does not have', () => {
    expect(faultsOf({ 'v1/contact/get.json': { ...call, response } })).toMatch(/at "": Unrecognized key: "response"/u);
  });

  test('refuses an error case without its code and retryability, and a call without responses', () => {
    const faults = faultsOf({
      'v1/contact/missing.json': { ...failure, expect: { ok: false } },
      'v1/contact/get.json': { ...call, responses: [] },
      'v1/setup.json': { source, callbackParams: { code: 1 }, responses: [response] },
    });
    expect(faults).toMatch(
      /get\.json at "responses"[\s\S]*missing\.json at "expect\.code"[\s\S]*setup\.json at "callbackParams\.code"/u,
    );
  });
});

describe('loadFixtures', () => {
  const directory = (name: string) => fileURLToPath(new URL(`../../testkit/fixtures/loader/${name}`, import.meta.url));

  test('reads every file below the directory into one value', async () => {
    expect(await loadFixtures(directory('sound'))).toEqual({ v1: { calls: { contact: { get: call } }, fields: {} } });
  });

  test('throws a usage error that lists the faults', async () => {
    await expect(loadFixtures(directory('faulty'))).rejects.toThrow(
      expect.objectContaining({ name: 'UsageError', message: expect.stringMatching(/faults:\n- v1\/notes\.txt/u) }),
    );
  });
});
