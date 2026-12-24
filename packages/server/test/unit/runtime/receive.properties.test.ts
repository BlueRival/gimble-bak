import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { receiveChanges } from '../../../src/runtime/receive.js';
import { watchChanges, watched } from '../../support/mock-changes.js';
import { openCrm } from '../../support/open-crm.js';

// The seed is fixed, so a run is the same every time.
const runs = { seed: 20261223, numRuns: 300 };
const address = 'https://app.example.com/changes';

it('refuses any request that does not hold the secret of a watch, and never throws', async () => {
  const { crm, input } = await openCrm({ objects: watched, changes: watchChanges() });
  const started = await crm.changes.watch({ address, objectTypes: ['company'] });
  if (!started.ok) throw new Error(started.error.message);
  const { watchId, watch } = started.value;
  const request = fc.record({
    method: fc.string(),
    url: fc.oneof(
      fc.constantFrom(`${address}?watch=${watchId}`, `${address}?watch=`, '/changes'),
      fc.webUrl(),
      fc.string(),
    ),
    headers: fc.dictionary(
      fc.constantFrom('X-Secret', 'x-secret', 'toString', '__proto__'),
      fc.oneof(fc.string(), fc.array(fc.string()), fc.constant(undefined)),
    ),
    body: fc.uint8Array(),
  });
  const saved = fc.oneof(fc.constantFrom(watch, undefined), fc.string());
  const { connector, options } = input;
  await fc.assert(
    fc.property(request, saved, async (sent, found) => {
      const got = await receiveChanges({ connector, options, request: sent, findWatch: async () => found });
      expect(got.ok).toBe(false);
    }),
    runs,
  );
});
