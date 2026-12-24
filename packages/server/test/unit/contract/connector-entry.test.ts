import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { parseJson } from '../../../src/connector.js';

const ErrorBody = z.looseObject({ policyName: z.string().optional() });

describe('the connector entry', () => {
  it('gives parseJson, so a classify can read an error body through a schema', () => {
    expect(parseJson('{"policyName":"DAILY","other":1}', ErrorBody)).toEqual({
      ok: true,
      value: { policyName: 'DAILY', other: 1 },
    });
    expect(parseJson('<html>', ErrorBody)).toEqual({
      ok: false,
      issues: [{ path: '', message: 'This is not valid JSON.' }],
    });
  });
});
