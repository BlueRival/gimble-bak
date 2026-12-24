import { RecordChange } from '@gimble/server';
import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { changes } from '../../src/changes.js';

// The seed is fixed, so a run is the same every time.
const runs = { seed: 20261223, numRuns: 500 };

/** Mostly a value the CRM could send. One that is not makes the whole body an error, so those are rare. */
const mostly = <T>(usual: fc.Arbitrary<T>) =>
  fc.oneof({ weight: 40, arbitrary: usual }, { weight: 1, arbitrary: fc.jsonValue() });
const notification = fc.record({
  token: fc.constant('s-1'),
  module: mostly(fc.constantFrom('Leads', 'users', 'Events', 'Quotes', 'toString')),
  ids: mostly(fc.array(fc.oneof(fc.constantFrom('1', '2'), fc.integer()), { maxLength: 3 })),
  operation: mostly(fc.constantFrom('insert', 'update', 'delete', 'toString')),
});
const read = (body: string) =>
  changes.read(
    { method: 'POST', url: 'https://app.example.com/changes?watch=w-1', headers: {}, body },
    { now: 0, secret: 's-1' },
  );

it('reads any notification with the token as valid changes or as an error, and never throws', async () => {
  await fc.assert(
    fc.property(notification, (sent) => {
      const got = read(JSON.stringify(sent));
      const whole = got.ok ? got.value.map((change) => ({ tenantId: 't-1', ...change })) : [];
      for (const change of whole) expect(RecordChange.safeParse(change).error).toBeUndefined();
      if (!got.ok) expect(got.error.code).toBe('response_invalid');
    }),
    runs,
  );
});

it('refuses any body without the token', async () => {
  const other = fc.record({
    module: fc.constant('Leads'),
    ids: fc.constant(['1']),
    operation: fc.string(),
    token: fc.jsonValue(),
  });
  const body = fc.oneof(
    other.map((sent) => JSON.stringify(sent)),
    fc.json(),
    fc.string(),
  );
  await fc.assert(
    fc.property(body, (sent) => {
      expect(read(sent).ok).toBe(false);
    }),
    runs,
  );
});
