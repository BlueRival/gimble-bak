import { RecordChange } from '@gimble/server';
import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { changes } from '../../src/changes.js';

// The seed is fixed, so a run is the same every time.
const runs = { seed: 20261223, numRuns: 500 };

/** Mostly a value the CRM could send. One that is not makes the whole body an error, so those are rare. */
const mostly = <T>(usual: fc.Arbitrary<T>) =>
  fc.oneof({ weight: 40, arbitrary: usual }, { weight: 1, arbitrary: fc.jsonValue() });
const id = mostly(fc.oneof(fc.constantFrom('1', '2'), fc.integer()));
const state = fc.option(
  fc.record({ type: mostly(fc.constantFrom('call', 'meeting', '')), pipeline_id: id }, { requiredKeys: [] }),
);
const event = fc.record({
  meta: fc.record(
    {
      action: mostly(fc.constantFrom('create', 'change', 'delete')),
      entity: fc.constantFrom('activity', 'stage', 'deal', 'person', 'toString', ''),
      entity_id: id,
      company_id: mostly(fc.constantFrom(7, '7')),
      merged_to_id: id,
      timestamp: mostly(fc.constantFrom('2026-01-01T00:00:00Z', '1767225600', '')),
    },
    { requiredKeys: ['action', 'entity', 'entity_id', 'company_id'] },
  ),
  data: state,
  previous: state,
});
const body = fc.oneof(
  event.map((sent) => JSON.stringify(sent)),
  fc.json(),
  fc.string(),
);

it('reads any proven body as valid changes or as an error, and never throws', async () => {
  const headers = { authorization: `Basic ${btoa('gimble:s-1')}` };
  await fc.assert(
    fc.property(body, (sent) => {
      const url = 'https://app.example.com/changes?watch=w-1';
      const got = changes.read({ method: 'POST', url, headers, body: sent }, { now: 0, secret: 's-1' });
      if (got.ok) for (const change of got.value) expect(RecordChange.safeParse(change).error).toBeUndefined();
      else expect(got.error.code).toBe('response_invalid');
    }),
    runs,
  );
});
