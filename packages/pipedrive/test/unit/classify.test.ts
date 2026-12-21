import { describe, expect, it } from 'vitest';
import { classify } from '../../src/classify.js';

const json = (status: number, body: object, headers: Record<string, string> = {}) =>
  classify({ status, headers, bodyText: JSON.stringify(body) });
const failure = (error: string) => ({ success: false, error, error_info: 'More about it.', data: null });
const code = (status: number, error = 'Refused') => {
  const got = json(status, failure(error));
  return got.kind === 'error' ? got.error.code : got.kind;
};

describe('classify', () => {
  it('passes a success and reads the burst limit headers as the rate quota', () => {
    const headers = { 'x-ratelimit-limit': '80', 'x-ratelimit-remaining': '79' };
    expect(json(200, { success: true }, headers)).toEqual({
      kind: 'ok',
      quota: { rule: 'rate', remaining: 79, limit: 80 },
    });
  });

  it('retries a 429 while the burst window is used up', () => {
    const got = json(429, failure('Too many requests'), { 'x-ratelimit-remaining': '0' });
    expect(got.kind === 'retry' && got.reason).toBe('rate_limited');
  });

  it('reports the daily budget as used up when a 429 comes with requests left in the burst window', () => {
    const got = json(429, failure('Too many requests'), { 'x-ratelimit-remaining': '12' });
    expect(got.kind === 'error' && got.error.code).toBe('quota_exhausted');
  });

  it('retries the HTML 403 that follows repeated 429s', () => {
    const got = classify({ status: 403, headers: { 'content-type': 'text/html' }, bodyText: '<html>blocked</html>' });
    expect(got.kind === 'retry' && got.reason).toBe('rate_limited');
  });

  it('reads 402 and 415 as plan restrictions, and 410 as gone', () => {
    expect([code(402), code(415), code(410)]).toEqual(['plan_restricted', 'plan_restricted', 'not_found']);
  });

  it('reads 401, 403, 404 and 400', () => {
    expect([code(401), code(403), code(404), code(400)]).toEqual([
      'auth_required',
      'permission_denied',
      'not_found',
      'validation_failed',
    ]);
  });

  it('reads the 403 for an entity limit as rejected', () => {
    expect(code(403, 'User account has reached a limit for an entity')).toBe('rejected');
  });

  it('retries 503 maintenance and refuses other server faults', () => {
    const maintenance = json(503, failure('Maintenance'));
    expect(maintenance.kind === 'retry' && maintenance.reason).toBe('unavailable');
    expect(code(500)).toBe('unavailable');
  });

  it('keeps the vendor message for the operator only', () => {
    const got = json(404, failure('Entity was not found'));
    expect(got.kind === 'error' && got.diagnostic).toEqual({ message: 'Entity was not found' });
    expect(got.kind === 'error' && got.error.message).not.toContain('Entity');
  });
});
