import { RecordChange } from '@gimble/server';
import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { changes } from '../../src/changes.js';

// The seed is fixed, so a run is the same every time.
const runs = { seed: 20261223, numRuns: 500 };

const id = fc.oneof(fc.constantFrom('1', '2', ''), fc.integer(), fc.jsonValue());
const state = fc.option(
  fc.record(
    { type: fc.oneof(fc.constantFrom('call', 'meeting', ''), fc.jsonValue()), pipeline_id: id },
    { requiredKeys: [] },
  ),
);
const event = fc.record({
  meta: fc.record(
    {
      action: fc.constantFrom('create', 'change', 'delete', 'merge'),
      entity: fc.constantFrom('activity', 'stage', 'deal', 'person', 'toString', ''),
      entity_id: id,
      company_id: fc.constantFrom(7, '7', ''),
      merged_to_id: id,
      timestamp: fc.oneof(fc.constantFrom('2026-01-01T00:00:00Z', '1767225600', ''), fc.jsonValue()),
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
