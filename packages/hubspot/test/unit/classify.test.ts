import { describe, expect, it } from 'vitest';
import { classify } from '../../src/classify.js';

const respond = (status: number, body: object | string = {}, headers: Record<string, string> = {}) => ({
  status,
  headers,
  bodyText: typeof body === 'string' ? body : JSON.stringify(body),
});

const vendorError = { status: 'error', message: 'Vendor text.', category: 'VALIDATION_ERROR', correlationId: 'x-1' };

describe('classify', () => {
  it('passes a success, with the rate reading from the rate limit headers', () => {
    const headers = { 'x-hubspot-ratelimit-max': '110', 'x-hubspot-ratelimit-remaining': '42' };
    expect(classify(respond(200, {}, headers))).toEqual({
      kind: 'ok',
      quota: { rule: 'rate', remaining: 42, limit: 110 },
    });
    expect(classify(respond(204, ''))).toEqual({ kind: 'ok' });
  });

  it('asks for a new sign-in on 401 and reports a missing scope on 403 as permission_denied', () => {
    expect(classify(respond(401, vendorError))).toMatchObject({ kind: 'error', error: { code: 'auth_required' } });
    expect(classify(respond(403, vendorError))).toMatchObject({ kind: 'error', error: { code: 'permission_denied' } });
  });

  it('reports 404 as not_found', () => {
    expect(classify(respond(404, vendorError))).toMatchObject({ kind: 'error', error: { code: 'not_found' } });
  });

  it('reports a 400 as validation_failed, with the property names the vendor gives as issue paths', () => {
    const body = {
      ...vendorError,
      errors: [{ message: 'Vendor text.', code: 'INVALID_INTEGER', context: { propertyName: ['numberofemployees'] } }],
    };
    const got = classify(respond(400, body));
    expect(got).toMatchObject({ kind: 'error', error: { code: 'validation_failed', retryable: false } });
    expect(got.kind === 'error' && got.error.issues).toEqual([
      { path: 'numberofemployees', message: 'The CRM refused this value.' },
    ]);
  });

  it('never copies the vendor text into the message, and gives it to the operator instead', () => {
    const got = classify(respond(400, vendorError));
    expect(JSON.stringify(got.kind === 'error' && got.error)).not.toContain('Vendor text.');
    expect(got).toMatchObject({ diagnostic: { code: 'VALIDATION_ERROR', message: 'Vendor text.' } });
  });

  it('retries a ten-second rate limit after the seconds in Retry-After', () => {
    const body = { ...vendorError, errorType: 'RATE_LIMIT', policyName: 'TEN_SECONDLY_ROLLING' };
    expect(classify(respond(429, body, { 'retry-after': '3' }))).toMatchObject({
      kind: 'retry',
      reason: 'rate_limited',
      afterMs: 3000,
    });
    expect(classify(respond(429, '<html>'))).toMatchObject({ kind: 'retry', reason: 'rate_limited' });
  });

  it('reports the daily limit as quota_exhausted, which a later call can pass', () => {
    const body = { ...vendorError, errorType: 'RATE_LIMIT', policyName: 'DAILY' };
    expect(classify(respond(429, body))).toMatchObject({
      kind: 'error',
      error: { code: 'quota_exhausted', retryable: true },
    });
  });

  it('retries a lock after 2 seconds and the passing server faults after their default delay', () => {
    expect(classify(respond(423))).toMatchObject({ kind: 'retry', reason: 'unavailable', afterMs: 2000 });
    for (const status of [502, 503, 504, 521, 523, 524]) {
      expect(classify(respond(status, '<html>'))).toMatchObject({ kind: 'retry', reason: 'unavailable' });
    }
  });

  it('reports a data center move as unavailable for the seconds in Retry-After, without waiting in the call', () => {
    expect(classify(respond(477, vendorError, { 'retry-after': '600' }))).toMatchObject({
      kind: 'error',
      error: { code: 'unavailable', retryable: true, retryAfterMs: 600000 },
    });
  });

  it('reports another 4xx as rejected, a redirect as response_invalid and a certificate fault as final', () => {
    expect(classify(respond(409, vendorError))).toMatchObject({ kind: 'error', error: { code: 'rejected' } });
    expect(classify(respond(302, ''))).toMatchObject({ kind: 'error', error: { code: 'response_invalid' } });
    expect(classify(respond(500, ''))).toMatchObject({ kind: 'retry', reason: 'unavailable' });
    expect(classify(respond(525, ''))).toMatchObject({
      kind: 'error',
      error: { code: 'unavailable', retryable: false },
    });
  });
});
