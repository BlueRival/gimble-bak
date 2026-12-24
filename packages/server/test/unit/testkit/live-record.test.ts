import { describe, expect, test } from 'vitest';
import type { CallFixture } from '../../../src/testkit/fixtures.js';
import { recordedCrm } from '../../../src/testkit/live-record.js';
import type { Exchange } from '../../../src/testkit/recording.js';
import { memoryCrm } from '../../testkit/memory-crm.js';

const exchange: Exchange = {
  request: { method: 'GET', url: 'https://api.example.com/things' },
  response: { status: 200, headers: {}, body: { items: [] } },
};

/** A Crm on the in-memory CRM whose recorder says every call sent one request, unless `silent` says it sent none. */
async function recording(options: { scrub?: (text: string) => string; silent?: () => boolean } = {}) {
  const { scrub = (text: string) => text, silent = () => false } = options;
  const saved = new Map<string, CallFixture>();
  const lines: string[] = [];
  const recorder = {
    take: () => (silent() ? [] : [exchange]),
    scrub,
    save: (file: string, fixture: CallFixture) => {
      saved.set(file, fixture);
    },
  };
  const base = await memoryCrm();
  const crm = recordedCrm(base, { recorder, source: 'sandbox 2026-01-01', log: (line) => lines.push(line) });
  return { base, crm, saved, lines };
}

describe('recordedCrm', () => {
  test('gives list the query as input, and an empty object without one', async () => {
    const { crm, saved } = await recording();
    await crm.companies.list({ pageSize: 5 });
    await crm.companies.list();
    expect([...saved.values()].map(({ input }) => input)).toEqual([{ pageSize: 5 }, {}]);
  });

  test('saves no users, who are the people of the account', async () => {
    const { crm, saved } = await recording();
    await crm.users.list();
    expect(saved.size).toBe(0);
  });

  test('saves listDeleted as list_deleted with its query', async () => {
    const { crm, saved } = await recording();
    await crm.companies.listDeleted({ since: '2026-01-01T00:00:00Z' });
    expect(saved.get('company/live-001-list_deleted.json')).toMatchObject({
      operation: 'list_deleted',
      input: { since: '2026-01-01T00:00:00Z' },
    });
  });

  test('saves convert with the id and the conversion', async () => {
    const { crm, saved } = await recording();
    const conversion = { contact: { mode: 'existing', id: 'p-1' }, company: { mode: 'none' } } as const;
    await crm.leads.convert('l-1', conversion);
    expect(saved.get('lead/live-001-convert.json')).toMatchObject({
      operation: 'convert',
      input: { id: 'l-1', input: conversion },
    });
  });

  test('puts options in the input only when the call has them', async () => {
    const { crm, saved } = await recording();
    await crm.companies.get('c-1');
    await crm.companies.get('c-1', { fields: ['name'] });
    await crm.companies.delete('c-1');
    expect([...saved.values()].map(({ input }) => input)).toEqual([
      { id: 'c-1' },
      { id: 'c-1', options: { fields: ['name'] } },
      { id: 'c-1' },
    ]);
  });

  test('saves nothing for a call that sent no request, and does not count it', async () => {
    let quiet = true;
    const { crm, saved } = await recording({ silent: () => quiet });
    await crm.companies.get('c-1');
    quiet = false;
    await crm.contacts.get('p-1');
    expect([...saved.keys()]).toEqual(['contact/live-001-get.json']);
  });

  test('gives the result of the call unchanged', async () => {
    const { crm } = await recording();
    expect(await crm.companies.get('c-404')).toMatchObject({
      ok: false,
      error: { code: 'not_found', operation: 'company.get', retryable: false },
    });
  });

  test('logs a fixture that scrub left as text that is not JSON, and saves nothing', async () => {
    const { crm, saved, lines } = await recording({ scrub: () => '{' });
    await crm.companies.get('c-1');
    expect(saved.size).toBe(0);
    expect(lines).toEqual([expect.stringMatching(/^Recording: company\/live-001-get\.json is not saved: \S/)]);
  });

  test('passes all, fields, capabilities, limits and close through to the Crm, and saves none of them', async () => {
    const { base, crm, saved } = await recording();
    const all = [];
    for await (const one of crm.companies.all()) all.push(one);
    expect(all).toEqual([]);
    expect(crm.fields).toBe(base.fields);
    expect(await crm.capabilities()).toEqual(await base.capabilities());
    expect(crm.limits()).toEqual(base.limits());
    await crm.close();
    expect(await base.companies.get('c-1')).toMatchObject({ ok: false });
    expect(saved.size).toBe(0);
  });
});
