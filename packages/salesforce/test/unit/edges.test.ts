import { RemoteId } from '@gimble/server';
import { Credentials, UsageError } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { apply, authFor } from '../../src/auth.js';
import { classify } from '../../src/classify.js';
import { fields } from '../../src/fields.js';
import { salesforce } from '../../src/index.js';
import { instantOf } from '../../src/map/time.js';
import { users } from '../../src/user.js';
import { authContext, callContext, fakeHttp } from './http.js';

const client = { clientId: 'client-1', clientSecret: 'secret-1' };
const apiKey = Credentials.parse({ kind: 'api_key', apiKey: 'key-1', attributes: {} });

describe('edges', () => {
  it('refuses options without a client secret or with a login host outside Salesforce', () => {
    expect(() => salesforce.configure({ clientId: 'client-1' })).toThrow(UsageError);
    expect(() => salesforce.configure({ ...client, loginHost: 'login.example.com' })).toThrow(/loginHost/);
  });

  it('reads no instant from text that is not a dateTime or names a day that does not exist', () => {
    const times = [undefined, null, '', 'soon', '2013-02-30T00:00:00Z', '2013-05-08T25:00:00Z'];
    expect(times.map(instantOf)).toEqual(times.map(() => undefined));
  });

  it('passes on failed token requests and failed reads of users and settings', async () => {
    const { http } = fakeHttp([{}, {}, {}, {}, {}]);
    const input = { redirectUri: 'https://a.test/cb', callbackParams: {}, attributes: {} };
    const exchanged = await authFor(client).exchange?.(authContext(http), input);
    const listed = await users.list?.(callContext(http), {});
    const got = await users.get?.(callContext(http), RemoteId.parse('005000000000001'), {});
    const settings = await fields.settings(callContext(http));
    expect([exchanged?.ok, listed?.ok, got?.ok, settings.ok]).toEqual([false, false, false, false]);
  });

  it('reads settings from an empty answer as no settings', async () => {
    const { http } = fakeHttp([{ done: true, records: [] }]);
    expect(await fields.settings(callContext(http))).toEqual({ ok: true, value: {} });
  });

  it('sends an API key as the bearer token, and refuses to refresh or names it on revoke', async () => {
    expect(apply(apiKey)).toEqual({ headers: { authorization: 'Bearer key-1' } });
    const { http, sent } = fakeHttp([]);
    const refreshed = await authFor(client).refresh?.(authContext(http), apiKey);
    expect(refreshed).toMatchObject({ ok: false, error: { code: 'auth_required' } });
    await authFor(client).revoke?.(authContext(http), apiKey);
    expect(sent[0]).toMatchObject({ url: '/services/oauth2/revoke', body: { value: { token: 'key-1' } } });
  });

  it('keeps no diagnostic for an error list that is empty or a body that is not JSON', () => {
    for (const bodyText of ['[]', 'down']) {
      expect(classify({ status: 500, headers: {}, bodyText })).not.toHaveProperty('diagnostic.message');
    }
  });
});
