import { Instant } from '@gimble/server';
import { describe, expect, it } from 'vitest';
import { deletedPage } from '../../src/deleted.js';
import { callContext, fakeHttp, instanceUrl } from './http.js';

const deal = { objectType: 'deal', sobject: 'Opportunity' } as const;
const company = { objectType: 'company', sobject: 'Account', mergeColumn: 'MasterRecordId' } as const;
const task = { objectType: 'task', sobject: 'Task', where: "TaskSubtype != 'Call'" } as const;
const since = Instant.parse('2025-12-20T00:00:00.000Z');

const idOf = (n: number) => `006000000000${String(n).padStart(3, '0')}AAA`;
const entry = (id: string, deletedDate: string) => ({ id, deletedDate });
const log = (entries: readonly object[], earliest = '2025-12-17T00:00:00.000+0000') => ({
  deletedRecords: entries,
  earliestDateAvailable: earliest,
  latestDateCovered: '2026-01-01T00:00:00.000+0000',
});
const rows = (records: readonly object[]) => ({ totalSize: records.length, done: true, records });

describe('deletedPage', () => {
  it('reads the delete log from since to past the current minute, oldest deletion first', async () => {
    const first = entry(idOf(2), '2025-12-22T10:00:00.000+0000');
    const second = entry(idOf(1), '2025-12-21T10:00:00.000+0000');
    const { http, sent } = fakeHttp([log([first, second])]);
    const got = await deletedPage(deal, callContext(http), { since });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      method: 'GET',
      url: `${instanceUrl}/services/data/v67.0/sobjects/Opportunity/deleted/`,
      query: { start: '2025-12-20T00:00:00Z', end: '2026-01-01T00:01:00Z' },
      operation: 'deal.list_deleted',
    });
    expect(got).toEqual({
      ok: true,
      value: {
        items: [
          { id: idOf(1), deletedAt: '2025-12-21T10:00:00.000Z' },
          { id: idOf(2), deletedAt: '2025-12-22T10:00:00.000Z' },
        ],
      },
    });
  });

  it('leaves out a record deleted before since in the same minute', async () => {
    const early = entry(idOf(1), '2025-12-20T00:00:10.000+0000');
    const late = entry(idOf(2), '2025-12-20T00:00:40.000+0000');
    const { http } = fakeHttp([log([early, late])]);
    const got = await deletedPage(deal, callContext(http), { since: Instant.parse('2025-12-20T00:00:30.000Z') });
    expect(got).toMatchObject({ ok: true, value: { items: [{ id: idOf(2) }] } });
  });

  it('refuses a since older than the oldest deletion the log still holds, naming that time', async () => {
    const { http } = fakeHttp([log([], '2025-12-24T00:00:00.000+0000')]);
    const got = await deletedPage(deal, callContext(http), { since });
    expect(got).toMatchObject({
      ok: false,
      error: { code: 'validation_failed', issues: [{ path: 'since' }] },
    });
    expect(got.ok ? '' : got.error.message).toContain('2025-12-24T00:00:00.000Z');
  });

  it('accepts a since at the oldest deletion the log holds', async () => {
    const { http } = fakeHttp([log([], '2025-12-20T00:00:00.000+0000')]);
    expect(await deletedPage(deal, callContext(http), { since })).toEqual({ ok: true, value: { items: [] } });
  });

  it('reads the record each deleted record was merged into, from the recycle bin', async () => {
    const [kept, merged] = ['001000000000001AAA', '001000000000002AAA'];
    const bin = rows([
      { Id: kept, MasterRecordId: null },
      { Id: merged, MasterRecordId: '001000000000009AAA' },
    ]);
    const deletions = [entry(kept, '2025-12-21T00:00:00.000+0000'), entry(merged, '2025-12-22T00:00:00.000+0000')];
    const { http, sent } = fakeHttp([log(deletions), bin]);
    const got = await deletedPage(company, callContext(http), { since });
    expect(sent[1]).toMatchObject({
      url: `${instanceUrl}/services/data/v67.0/queryAll`,
      query: { q: `SELECT Id, MasterRecordId FROM Account WHERE Id IN ('${kept}', '${merged}')` },
      operation: 'company.list_deleted',
    });
    expect(got).toMatchObject({
      ok: true,
      value: { items: [{ id: kept }, { id: merged, mergedInto: '001000000000009AAA' }] },
    });
    expect(got.ok && got.value.items[0]).not.toHaveProperty('mergedInto');
  });

  it('leaves out a record of another kind, and keeps one the recycle bin no longer holds', async () => {
    const [mine, other, gone] = ['00T000000000001AAA', '00T000000000002AAA', '00T000000000003AAA'];
    const deletions = [mine, other, gone].map((id, n) => entry(id, `2025-12-2${n + 1}T00:00:00.000+0000`));
    const { http, sent } = fakeHttp([log(deletions), rows([{ Id: mine }, { Id: other }]), rows([{ Id: mine }])]);
    const got = await deletedPage(task, callContext(http), { since });
    const ids = `('${mine}', '${other}', '${gone}')`;
    expect(sent[1]?.query).toEqual({ q: `SELECT Id FROM Task WHERE Id IN ${ids}` });
    expect(sent[2]?.query).toEqual({ q: `SELECT Id FROM Task WHERE Id IN ${ids} AND TaskSubtype != 'Call'` });
    expect(got).toMatchObject({ ok: true, value: { items: [{ id: mine }, { id: gone }] } });
  });

  it('gives 200 records a page and goes on after the cursor', async () => {
    const deletions = Array.from({ length: 201 }, (_, n) => entry(idOf(n), '2025-12-21T00:00:00.000+0000'));
    const first = fakeHttp([log(deletions)]);
    const page = await deletedPage(deal, callContext(first.http), { since });
    expect(page.ok && page.value.items).toHaveLength(200);
    const cursor = page.ok ? page.value.nextCursor : undefined;
    expect(cursor).toBeDefined();
    const second = fakeHttp([log(deletions)]);
    const next = await deletedPage(deal, callContext(second.http), { since, ...(cursor ? { cursor } : {}) });
    expect(next).toEqual({ ok: true, value: { items: [{ id: idOf(200), deletedAt: '2025-12-21T00:00:00.000Z' }] } });
  });

  it('refuses a cursor that did not come from this list, without a call', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await deletedPage(deal, callContext(http), { since, cursor: 'page-2' });
    expect(got).toMatchObject({
      ok: false,
      error: { code: 'validation_failed', issues: [{ path: 'cursor' }] },
    });
    expect(sent).toHaveLength(0);
  });

  it('makes no other call when nothing was deleted', async () => {
    const { http, sent } = fakeHttp([log([])]);
    expect(await deletedPage(company, callContext(http), { since })).toEqual({ ok: true, value: { items: [] } });
    expect(sent).toHaveLength(1);
  });

  it('passes on a delete log or a recycle bin answer that cannot be read', async () => {
    const unreadable = fakeHttp([{ deletedRecords: 'none' }]);
    expect(await deletedPage(deal, callContext(unreadable.http), { since })).toMatchObject({ ok: false });
    const deletions = [entry('001000000000001AAA', '2025-12-21T00:00:00.000+0000')];
    const bin = fakeHttp([log(deletions), { records: 'none' }]);
    expect(await deletedPage(company, callContext(bin.http), { since })).toMatchObject({ ok: false });
    const kinds = fakeHttp([log(deletions), rows([]), { records: 'none' }]);
    expect(await deletedPage(task, callContext(kinds.http), { since })).toMatchObject({ ok: false });
    const untimed = fakeHttp([log([entry(idOf(1), 'yesterday')])]);
    expect(await deletedPage(deal, callContext(untimed.http), { since })).toMatchObject({ ok: false });
  });
});
