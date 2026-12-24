import { describe, expect, it } from 'vitest';
import { auth } from '../../src/auth.js';
import { classify } from '../../src/classify.js';
import { setup } from '../../src/setup.js';
import { authContext, fakeHttp } from './http.js';

const bundleAlias = 'example.myfreshworks.com';

describe('setup', () => {
  it.each([
    bundleAlias,
    ` https://${bundleAlias}/crm/sales/contacts/1 `,
    'Example.MyFreshworks.com',
    `${bundleAlias}/crm/sales`,
  ])('takes the account address "%s"', (typed) => {
    expect(setup.plan({ apiKey: ' key-1 ', bundleAlias: typed })).toEqual({
      ok: true,
      value: { kind: 'api_key', apiKey: 'key-1', attributes: { bundleAlias } },
    });
  });

  it.each([
    '',
    `http://${bundleAlias}`,
    `${bundleAlias}.evil.test`,
    `evil.test/${bundleAlias}`,
    `${bundleAlias}:8443`,
    `user@${bundleAlias}`,
    'myfreshworks.com',
  ])('refuses the account address "%s"', (typed) => {
    const got = setup.plan({ apiKey: 'key-1', bundleAlias: typed });
    expect(got.ok ? undefined : got.error.issues?.map(({ path }) => path)).toEqual(['bundleAlias']);
  });

  it('refuses an empty key', () => {
    const got = setup.plan({ apiKey: ' ', bundleAlias });
    expect(got.ok ? undefined : got.error.issues?.map(({ path }) => path)).toEqual(['apiKey']);
  });
});

describe('auth', () => {
  it('checks the key with one call and names the account by its address', async () => {
    const { http, sent } = fakeHttp([{ users: [{ id: 1, display_name: 'Ada Example' }] }]);
    const got = await auth.verifyApiKey(authContext(http), { apiKey: 'key-1', attributes: { bundleAlias } });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      url: `https://${bundleAlias}/crm/sales/api/selector/owners`,
      headers: { authorization: 'Token token=key-1' },
      auth: 'none',
    });
    expect(got).toMatchObject({
      ok: true,
      value: { tenants: [{ tenantId: bundleAlias }], credentials: { apiKey: 'key-1', attributes: { bundleAlias } } },
    });
  });
});

describe('classify', () => {
  const answer = (status: number, headers = {}, bodyText = '') => classify({ status, headers, bodyText });

  it.each([
    [400, 'validation_failed'],
    [401, 'auth_required'],
    [403, 'permission_denied'],
    [404, 'not_found'],
    [422, 'rejected'],
    [302, 'response_invalid'],
    [500, 'unavailable'],
  ])('reads status %i as %s', (status, code) => {
    expect(answer(status)).toMatchObject({ kind: 'error', error: { code, retryable: false } });
  });

  it('waits as long as a 429 asks, and leaves the wait to core when it does not', () => {
    expect(answer(429, { 'retry-after': '7' })).toMatchObject({ kind: 'retry', reason: 'rate_limited', afterMs: 7000 });
    expect(answer(429)).not.toHaveProperty('afterMs');
  });

  it('keeps the text of the CRM for the operator only', () => {
    const got = answer(400, {}, '{"errors":{"code":400,"message":["Email is wrong"]}}');
    expect(got).toMatchObject({ diagnostic: { code: '400', message: 'Email is wrong' } });
    expect(JSON.stringify(got.kind === 'error' && got.error)).not.toContain('Email');
  });
});
