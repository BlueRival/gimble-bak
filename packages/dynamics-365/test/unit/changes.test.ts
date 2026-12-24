import { RecordChange } from '@gimble/server';
import { fail, type HttpClient } from '@gimble/server/connector';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { changes } from '../../src/changes.js';
import { callContext, fakeHttp } from './http.js';

const address = 'https://app.example.com/changes?watch=w-1';
const guid = (last: number) => `00000000-0000-4000-8000-${String(last).padStart(12, '0')}`;
const filter = (table: string, name: string, last: number) => ({
  sdkmessagefilterid: guid(last),
  primaryobjecttypecode: table,
  sdkmessageid: { sdkmessageid: guid(last + 100), name },
});
const filters = {
  value: [filter('account', 'Create', 1), filter('account', 'Update', 2), filter('account', 'Delete', 3)],
};
const endpoint = { serviceendpointid: guid(9) };
const step = { sdkmessageprocessingstepid: guid(10) };
const start = async (answers: readonly object[]) => {
  const { http, sent } = fakeHttp(answers);
  const got = await changes.start(callContext(http), { address, secret: 's-1', objectTypes: ['company'] });
  return { got, sent, calls: sent.map(({ method, url }) => `${method} ${url.split('/v9.2/')[1] ?? ''}`) };
};
const read = (body: string, url = `${address}&code=s-1`) =>
  changes.read({ method: 'POST', url, headers: {}, body }, { now: 0, secret: 's-1' });
const context = {
  MessageName: 'Update',
  PrimaryEntityName: 'account',
  PrimaryEntityId: guid(7).toUpperCase(),
  OrganizationId: guid(8),
  OperationCreatedOn: '/Date(1767225600000-0700)/',
};

describe('changes', () => {
  it('makes one webhook, with one asynchronous step for each table and message', async () => {
    const { got, sent, calls } = await start([filters, endpoint, step, step, step]);
    expect(calls).toEqual([
      'GET sdkmessagefilters',
      'POST serviceendpoints',
      'POST sdkmessageprocessingsteps',
      'POST sdkmessageprocessingsteps',
      'POST sdkmessageprocessingsteps',
    ]);
    expect(sent[1]?.body).toMatchObject({ value: { contract: 8, url: address, authtype: 4, authvalue: 's-1' } });
    expect(sent[2]?.body).toMatchObject({
      value: {
        mode: 1,
        stage: 40,
        'eventhandler_serviceendpoint@odata.bind': `/serviceendpoints(${guid(9)})`,
        'sdkmessageid@odata.bind': `/sdkmessages(${guid(101)})`,
        'sdkmessagefilterid@odata.bind': `/sdkmessagefilters(${guid(1)})`,
      },
    });
    expect(got).toEqual({ ok: true, value: { attributes: { endpoint: guid(9) } } });
  });

  it('makes nothing when the environment has no such message for a table', async () => {
    const { got, calls } = await start([{ value: filters.value.slice(1) }]);
    expect(got).toMatchObject({ ok: false, error: { code: 'rejected' } });
    expect(calls).toHaveLength(1);
  });

  it('deletes the webhook, and its steps with it, when a step is refused', async () => {
    const { got, calls } = await start([filters, endpoint, step, {}]);
    expect(got).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
    expect(calls.at(-1)).toBe(`DELETE serviceendpoints(${guid(9)})`);
  });

  it('goes no further when the messages cannot be read or the webhook is refused', async () => {
    expect((await start([{}])).calls).toEqual(['GET sdkmessagefilters']);
    const { got, calls } = await start([filters, {}]);
    expect(got).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
    expect(calls).toEqual(['GET sdkmessagefilters', 'POST serviceendpoints']);
  });

  it('stops by deleting the webhook, and says when that fails', async () => {
    const { http, sent } = fakeHttp([null]);
    expect((await changes.stop(callContext(http), { attributes: { endpoint: guid(9) } })).ok).toBe(true);
    expect((await changes.stop(callContext(http), { attributes: {} })).ok).toBe(true);
    expect(sent).toMatchObject([{ method: 'DELETE' }]);
    const text: HttpClient['text'] = async () => fail('not_found', 'Gone.');
    const gone = await changes.stop(callContext({ ...http, text }), { attributes: { endpoint: guid(9) } });
    expect(gone).toMatchObject({ ok: false, error: { code: 'not_found' } });
  });

  it('reads the record, the account and the time', () => {
    expect(read(JSON.stringify(context))).toEqual({
      ok: true,
      value: [
        { tenantId: guid(8), objectType: 'company', id: guid(7), change: 'updated', at: '2026-01-01T00:00:00.000Z' },
      ],
    });
    const { OperationCreatedOn: _, ...undated } = context;
    expect(read(JSON.stringify(undated))).toMatchObject({ value: [{ id: guid(7) }] });
    expect(read(JSON.stringify({ ...context, PrimaryEntityName: 'incident' }))).toEqual({ ok: true, value: [] });
  });

  it('refuses a request without the key in its address before it reads the body', () => {
    expect(read('{"', address)).toMatchObject({ error: { code: 'permission_denied' } });
    expect(read('{"', `${address}&code=s-2`)).toMatchObject({ error: { code: 'permission_denied' } });
  });

  it('reads any body with the key as valid changes or as an error, and never throws', async () => {
    const mostly = (...usual: readonly string[]) =>
      fc.oneof({ weight: 20, arbitrary: fc.constantFrom(...usual) }, { weight: 1, arbitrary: fc.jsonValue() });
    const sent = fc.record({
      MessageName: mostly('Create', 'Update', 'Delete', 'Merge', 'toString'),
      PrimaryEntityName: mostly('account', 'phonecall', 'systemuser', 'toString'),
      PrimaryEntityId: mostly(guid(1), guid(2)),
      OrganizationId: mostly(guid(8)),
      OperationCreatedOn: mostly('/Date(1767225600000)/', '/Date(99999999999999999999)/', '/Date(-1)/', ''),
    });
    const body = fc.oneof({ weight: 5, arbitrary: sent.map((one) => JSON.stringify(one)) }, fc.json(), fc.string());
    await fc.assert(
      fc.property(body, (text) => {
        const got = read(text);
        if (got.ok) for (const change of got.value) expect(RecordChange.safeParse(change).error).toBeUndefined();
        else expect(got.error.code).toBe('response_invalid');
      }),
      { seed: 20261223, numRuns: 200 },
    );
  });
});
