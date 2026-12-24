import { createHmac } from 'node:crypto';
import { RecordChange } from '@gimble/server';
import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { changesFor } from '../../src/changes.js';

// The seed is fixed, so a run is the same every time.
const runs = { seed: 20261223, numRuns: 500 };
const now = 1_767_225_600_000;
const { changes } = changesFor({ clientId: 'client-1', clientSecret: 'secret-1' });

/** Mostly a value the CRM could send. One that is not makes the whole body an error, so those are rare. */
const mostly = <T>(usual: fc.Arbitrary<T>) =>
  fc.oneof({ weight: 40, arbitrary: usual }, { weight: 1, arbitrary: fc.jsonValue() });
const id = mostly(fc.oneof(fc.constantFrom('1', '2', '0-1', '0-48', '__proto__'), fc.integer()));
const type = fc.constantFrom(
  'contact.creation',
  'company.merge',
  'object.merge',
  'object.restore',
  'toString.merge',
  '',
);
const event = fc.record(
  {
    subscriptionType: type,
    eventType: type,
    portalId: mostly(fc.constantFrom(33, '33')),
    objectId: id,
    objectTypeId: id,
    occurredAt: mostly(fc.constantFrom(0, now)),
    primaryObjectId: id,
    mergedObjectIds: fc.array(id, { maxLength: 3 }),
    newObjectId: id,
    fromObjectId: id,
  },
  { requiredKeys: ['portalId'] },
);
const body = fc.oneof(
  fc.array(event, { maxLength: 3 }).map((events) => JSON.stringify(events)),
  fc.json(),
  fc.string(),
);

it('reads any signed body as valid changes or as an error, and never throws', async () => {
  await fc.assert(
    fc.property(body, (sent) => {
      const url = 'https://app.example.com/crm';
      const signature = createHmac('sha256', 'secret-1').update(`POST${url}${sent}${now}`).digest('base64');
      const headers = { 'x-hubspot-signature-v3': signature, 'x-hubspot-request-timestamp': String(now) };
      const got = changes?.read({ method: 'POST', url, headers, body: sent }, { now });
      if (got?.ok) for (const change of got.value) expect(RecordChange.safeParse(change).error).toBeUndefined();
      else expect(got?.error.code).toBe('response_invalid');
    }),
    runs,
  );
});

it('refuses any request that is not signed, whatever its address and headers hold', async () => {
  const header = fc.dictionary(
    fc.constantFrom('x-hubspot-signature-v3', 'x-hubspot-request-timestamp'),
    fc.oneof(fc.string(), fc.constant(String(now))),
  );
  const address = fc.oneof(
    fc.webUrl({ withQueryParameters: true }),
    fc.constant('https://app.example.com/%E0%A4%A?a=%3A%'),
  );
  await fc.assert(
    fc.property(address, header, body, (url, headers, sent) => {
      const got = changes?.read({ method: 'POST', url, headers, body: sent }, { now });
      expect(got).toMatchObject({ ok: false, error: { code: 'permission_denied' } });
    }),
    runs,
  );
});
