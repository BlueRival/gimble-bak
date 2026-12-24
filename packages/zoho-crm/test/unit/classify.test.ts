import { describe, expect, it } from 'vitest';
import { classify, classifyToken } from '../../src/classify.js';

const answer = (status: number, body: object, headers: Record<string, string> = {}) => ({
  status,
  headers,
  bodyText: JSON.stringify(body),
});
const failure = (code: string) => ({ code, details: {}, message: 'About Ada Example', status: 'error' });
const code = (status: number, vendor: string) => {
  const got = classify(answer(status, failure(vendor)));
  return got.kind === 'error' ? got.error.code : got.kind;
};

describe('classify', () => {
  it('passes a success, and an empty 204', () => {
    expect(classify(answer(200, { data: [] }))).toEqual({ kind: 'ok' });
    expect(classify({ status: 204, headers: {}, bodyText: '' })).toEqual({ kind: 'ok' });
  });

  it('reads the credits left when the header is there', () => {
    expect(classify(answer(200, {}, { 'x-api-credits-remaining': '2400' }))).toEqual({
      kind: 'ok',
      quota: { rule: 'daily_quota', remaining: 2400 },
    });
  });

  it.each([
    [400, 'INVALID_DATA', 'validation_failed'],
    [400, 'MANDATORY_NOT_FOUND', 'validation_failed'],
    [400, 'DUPLICATE_DATA', 'duplicate'],
    [400, 'ID_ALREADY_CONVERTED', 'conflict'],
    [400, 'RECORD_LOCKED', 'rejected'],
    [400, 'AUTHORIZATION_FAILED', 'permission_denied'],
    [401, 'INVALID_TOKEN', 'auth_required'],
    [401, 'OAUTH_SCOPE_MISMATCH', 'permission_denied'],
    [403, 'NO_PERMISSION', 'permission_denied'],
    [404, 'INVALID_URL_PATTERN', 'not_found'],
    [412, 'ALREADY_MODIFIED', 'conflict'],
    [500, 'INTERNAL_ERROR', 'unavailable'],
  ])('reads %i %s as %s', (status, vendor, unified) => {
    expect(code(status, vendor)).toBe(unified);
  });

  it('reads the code of the one record of a write', () => {
    const got = classify(answer(400, { data: [failure('DUPLICATE_DATA')] }));
    expect(got.kind === 'error' && got.error.code).toBe('duplicate');
  });

  it('retries a 429', () => {
    const got = classify(answer(429, failure('TOO_MANY_REQUESTS')));
    expect(got.kind === 'retry' && got.reason).toBe('rate_limited');
  });

  it('keeps the vendor code and message for the operator only', () => {
    const got = classify(answer(400, failure('INVALID_DATA')));
    expect(got.kind === 'error' && got.diagnostic).toEqual({ code: 'INVALID_DATA', message: 'About Ada Example' });
    expect(got.kind === 'error' && got.error.message).not.toContain('Ada');
  });
});

describe('classifyToken', () => {
  it('asks for a new sign-in when the accounts server refuses the code, whatever the status', () => {
    for (const status of [200, 400]) {
      const got = classifyToken(answer(status, { error: 'invalid_code' }));
      expect(got.kind === 'error' && got.error.code).toBe('auth_required');
    }
  });

  it('retries when too many tokens were asked for', () => {
    const got = classifyToken(answer(400, { error: 'Access Denied', status: 'failure' }));
    expect(got.kind === 'retry' && got.reason).toBe('rate_limited');
  });
});
