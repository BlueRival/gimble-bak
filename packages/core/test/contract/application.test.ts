import { describe, expect, it } from 'vitest';
import * as trailboss from '../../src/index.js';
import { deal } from '../samples/deals.js';
import { oauthConnection } from '../samples/connections.js';
import { handlers } from '../support/deal-handlers.js';
import { fakeClock } from '../support/fake-clock.js';
import { mockConnector, mockFeatures, mockVersion } from '../support/mock-connector.js';
import { json, mockFetch } from '../support/mock-fetch.js';
import { mockStore } from '../support/mock-store.js';

const { credentials, tenant } = oauthConnection();

/** A connector that signs in and reads deals over HTTP. */
function acme() {
  const { auth } = mockConnector().configure({});
  return mockConnector({
    auth: {
      ...auth,
      authorizationUrl: ({ state }) => `https://login.example.com/?state=${state}`,
      exchange: async () => ({ ok: true, value: { credentials, tenants: [tenant] } }),
    },
    versions: {
      v2: mockVersion({
        features: mockFeatures('deal'),
        objects: {
          deal: {
            ...handlers(),
            get: async ({ http }, id) => {
              const url = `https://api.example.com/deals/${id}`;
              const request = { operation: 'deal.get', method: 'GET', url, retrySafe: true, auth: 'grant' } as const;
              const got = await http.text(request, () => ({ kind: 'ok' }));
              return got.ok ? { ok: true, value: deal() } : got;
            },
          },
        },
      }),
    },
  });
}

/** Goes through the sign-in of `acme` and gives the saved connection. */
async function setUp(target: trailboss.Target, runtime: trailboss.Runtime): Promise<string> {
  const step = await trailboss.startSetup({ ...target, ...runtime, returnUrl: 'https://app.example.com/return' });
  if (!step.ok || step.value.kind !== 'redirect') throw new Error('The setup did not redirect.');
  const { setup, setupId: state } = step.value;
  const last = await trailboss.continueSetup({ ...target, ...runtime, setup, input: { state, code: 'code-1' } });
  if (!last.ok || last.value.kind !== 'ready') throw new Error('The setup is not ready.');
  return last.value.connection;
}

describe('an application', () => {
  it('sets up a connection, uses it and reads what it is, through the public functions', async () => {
    const web = mockFetch(() => json(200, {}));
    const target: trailboss.Target = { connector: acme(), options: {} };
    const runtime: trailboss.Runtime = { clock: fakeClock(), fetch: web.fetch };

    const store = mockStore(await setUp(target, runtime));
    const opened = await trailboss.connect({ ...target, ...runtime, connection: store.saved(), update: store.update });
    if (!opened.ok) throw new Error(opened.error.message);
    const crm: trailboss.Crm = opened.value;
    expect(await crm.deals.get('d-1')).toEqual({ ok: true, value: deal() });
    expect(web.sent.map(({ url }) => String(url))).toEqual(['https://api.example.com/deals/d-1']);

    const summary = trailboss.inspect({ ...target, connection: store.saved() });
    expect(summary).toMatchObject({ ok: true, value: { tenantId: tenant.tenantId, connectorVersion: 'v2' } });
  });
});
