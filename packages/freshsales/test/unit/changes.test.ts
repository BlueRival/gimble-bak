import { RecordChange } from '@gimble/server';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { changes } from '../../src/changes.js';
import { callContext, fakeHttp } from './http.js';

const address = 'https://app.example.com/changes?watch=w-1';
const read = (body: string, headers: Readonly<Record<string, string>> = { 'x-gimble-secret': 's-1' }) =>
  changes.read({ method: 'POST', url: address, headers, body }, { now: 0, secret: 's-1' });

describe('changes', () => {
  it('sends nothing, and gives two workflows for each object to make by hand', async () => {
    const { http, sent } = fakeHttp([]);
    const input = { address, secret: 's-1', objectTypes: ['company', 'deal'] } as const;
    const got = await changes.start(callContext(http), input);
    expect(sent).toEqual([]);
    const steps = got.ok ? (got.value.steps ?? []) : [];
    expect(steps).toHaveLength(4);
    expect(steps[0]).toEqual({
      text: expect.stringContaining('Accounts'),
      values: [
        { label: 'Trigger', value: 'When the record is created' },
        { label: 'Callback URL', value: address },
        { label: 'Custom header', value: 'X-Gimble-Secret: s-1' },
        { label: 'Content', value: '{"object":"company","change":"created","id":"{{sales_account.id}}"}' },
      ],
    });
    expect((await changes.stop(callContext(http), { attributes: {} })).ok).toBe(true);
  });

  it('reads the content of its own steps once the CRM has filled in the id', async () => {
    const input = { address, secret: 's-1', objectTypes: ['company', 'contact', 'deal'] } as const;
    const got = await changes.start(callContext(fakeHttp([]).http), input);
    const contents = got.ok ? (got.value.steps ?? []).map(({ values }) => values.at(-1)?.value ?? '') : [];
    const all = contents.flatMap((content) => {
      const one = read(content.replace(/\{\{\w+\.id\}\}/, '12'));
      return one.ok ? one.value : [];
    });
    expect(all.map(({ objectType, change }) => `${objectType} ${change}`)).toEqual([
      'company created',
      'company updated',
      'contact created',
      'contact updated',
      'deal created',
      'deal updated',
    ]);
  });

  it('refuses a request without the secret before it reads the body', () => {
    expect(read('{"', {})).toMatchObject({ error: { code: 'permission_denied' } });
    expect(read('{"', { 'x-gimble-secret': 's-2' })).toMatchObject({ error: { code: 'permission_denied' } });
  });

  it('gives an error for an id that the CRM did not fill in', () => {
    const left = read('{"object":"deal","change":"created","id":"{{deal.id}}"}');
    expect(left).toMatchObject({ error: { code: 'response_invalid' } });
  });

  it('reads any body with the secret as a valid change or as an error, and never throws', async () => {
    const part = (...usual: readonly string[]) =>
      fc.oneof({ weight: 20, arbitrary: fc.constantFrom(...usual) }, { weight: 1, arbitrary: fc.jsonValue() });
    const sent = fc.record({
      object: part('company', 'contact', 'deal', 'toString'),
      change: part('created', 'updated', 'merged'),
      id: part('1', '20', ''),
    });
    const body = fc.oneof({ weight: 5, arbitrary: sent.map((one) => JSON.stringify(one)) }, fc.json(), fc.string());
    await fc.assert(
      fc.property(body, (text) => {
        const got = read(text);
        const whole = got.ok ? got.value.map((change) => ({ tenantId: 't-1', ...change })) : [];
        for (const change of whole) expect(RecordChange.safeParse(change).error).toBeUndefined();
        if (!got.ok) expect(got.error.code).toBe('response_invalid');
      }),
      { seed: 20261223, numRuns: 500 },
    );
  });
});
