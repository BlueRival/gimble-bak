import { TenantSummary } from 'gimble/connector';
import { describe, expect, it } from 'vitest';
import { fields } from '../../src/fields.js';
import { authContext, fakeHttp } from './http.js';

const fieldsContext = (http: Parameters<typeof authContext>[0]) => ({
  ...authContext(http),
  tenant: TenantSummary.parse({ tenantId: '5001', attributes: {} }),
  credentials: {
    kind: 'oauth',
    accessToken: 'a',
    attributes: { apiDomain: 'https://example-co.pipedrive.com' },
  } as const,
});

describe('fields', () => {
  it('reads the settings from the current user on the company host', async () => {
    const me = { success: true, data: { id: 1, default_currency: 'EUR', timezone_name: 'Europe/Berlin' } };
    const { http, sent } = fakeHttp([me]);
    const got = await fields.settings(fieldsContext(http));
    expect(sent[0]?.url).toBe('https://example-co.pipedrive.com/api/v1/users/me');
    expect(got).toEqual({ ok: true, value: { defaultCurrency: 'EUR', timeZone: 'Europe/Berlin' } });
  });

  it('gives users no fields, and refuses objects this connector does not read yet', async () => {
    const { http } = fakeHttp([]);
    expect(await fields.list(fieldsContext(http), 'user')).toEqual({ ok: true, value: [] });
    const deal = await fields.list(fieldsContext(http), 'deal');
    expect(deal.ok || deal.error.code).toBe('unsupported');
  });
});
