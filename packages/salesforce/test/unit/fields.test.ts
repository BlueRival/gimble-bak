import { describe, expect, it } from 'vitest';
import { fields } from '../../src/fields.js';
import { callContext, fakeHttp, instanceUrl } from './http.js';

const org = (zone: string | null) => ({
  done: true,
  totalSize: 1,
  records: [{ attributes: { type: 'Organization' }, TimeZoneSidKey: zone }],
});

describe('fields', () => {
  it('reads the time zone of the org', async () => {
    const { http, sent } = fakeHttp([org('America/Los_Angeles')]);
    const got = await fields.settings(callContext(http));
    expect(sent[0]?.url).toBe(`${instanceUrl}/services/data/v67.0/query`);
    expect(sent[0]?.query).toEqual({ q: 'SELECT TimeZoneSidKey FROM Organization' });
    expect(got).toEqual({ ok: true, value: { timeZone: 'America/Los_Angeles' } });
  });

  it('gives no settings when the org has no time zone', async () => {
    const { http } = fakeHttp([org(null)]);
    expect(await fields.settings(callContext(http))).toEqual({ ok: true, value: {} });
  });

  it('gives users no custom fields, and every other object unsupported', async () => {
    const { http, sent } = fakeHttp([]);
    expect(await fields.list(callContext(http), 'user', undefined)).toEqual({ ok: true, value: { items: [] } });
    const got = await fields.list(callContext(http), 'contact', undefined);
    expect(got).toMatchObject({ ok: false, error: { code: 'unsupported' } });
    expect(sent).toEqual([]);
  });
});
