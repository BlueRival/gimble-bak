import { describe, expect, it } from 'vitest';
import { classify } from '../../src/classify.js';

const json = (status: number, body: object, headers: Record<string, string> = {}) =>
  classify({ status, headers, bodyText: JSON.stringify(body) });
const failure = (errorCode: string, message = 'Refused.') => [{ errorCode, message, fields: [] }];
const code = (status: number, errorCode = 'SOMETHING') => {
  const got = json(status, failure(errorCode));
  return got.kind === 'error' ? got.error.code : got.kind;
};

describe('classify', () => {
  it('passes a success and reads the daily API usage header as the daily quota', () => {
    const headers = { 'sforce-limit-info': 'api-usage=10018/100000; api-bursts=1/750' };
    expect(json(200, {}, headers)).toEqual({
      kind: 'ok',
      quota: { rule: 'daily_quota', remaining: 89982, limit: 100000 },
    });
  });

  it('passes a success without a usable usage header as it is', () => {
    expect(json(204, {})).toEqual({ kind: 'ok' });
    expect(json(200, {}, { 'sforce-limit-info': 'api-usage=lots' })).toEqual({ kind: 'ok' });
  });

  it('reads a 403 over the request limit as the daily budget used up', () => {
    const got = json(403, failure('REQUEST_LIMIT_EXCEEDED', 'TotalRequests Limit exceeded.'));
    expect(got).toMatchObject({ kind: 'error', error: { code: 'quota_exhausted', retryable: true } });
  });

  it('reads a 403 for an org without API access as a plan restriction, and any other 403 as no permission', () => {
    expect([code(403, 'API_DISABLED_FOR_ORG'), code(403, 'INSUFFICIENT_ACCESS')]).toEqual([
      'plan_restricted',
      'permission_denied',
    ]);
  });

  it('reads 401, 404, 410 and 400', () => {
    expect([code(401, 'INVALID_SESSION_ID'), code(404, 'NOT_FOUND'), code(410), code(400, 'MALFORMED_QUERY')]).toEqual([
      'auth_required',
      'not_found',
      'not_found',
      'validation_failed',
    ]);
  });

  it('reads a refused grant at the token endpoint as a new sign-in needed', () => {
    const got = json(400, { error: 'invalid_grant', error_description: 'expired access/refresh token' });
    expect(got).toMatchObject({
      kind: 'error',
      error: { code: 'auth_required' },
      diagnostic: { message: 'invalid_grant' },
    });
  });

  it('reads 409 and 412 as conflicts', () => {
    expect([code(409), code(412)]).toEqual(['conflict', 'conflict']);
  });

  it('retries a 503 and reports other server errors as unavailable', () => {
    expect([code(503), code(500), code(502)]).toEqual(['retry', 'unavailable', 'unavailable']);
  });

  it('refuses a redirect, and reads a status the docs do not name as rejected', () => {
    expect([code(300), code(418)]).toEqual(['response_invalid', 'rejected']);
  });

  it('passes the vendor error code and message to the diagnostic, and copes with a body that is not JSON', () => {
    expect(json(404, failure('NOT_FOUND', 'The requested resource does not exist'))).toMatchObject({
      diagnostic: { message: 'NOT_FOUND: The requested resource does not exist' },
    });
    const got = classify({ status: 500, headers: {}, bodyText: '<html>down</html>' });
    expect(got).toMatchObject({ kind: 'error', error: { code: 'unavailable' }, diagnostic: {} });
  });

  describe('a composite call', () => {
    const halted = { httpStatusCode: 400, body: failure('PROCESSING_HALTED', 'Rolled back.'), referenceId: 'deal' };
    const composite = (...compositeResponse: object[]) => json(200, { compositeResponse });
    const saved = (...errors: object[]) => ({ success: errors.length === 0, errors });
    const rolledBack = { statusCode: 'ALL_OR_NONE_OPERATION_ROLLED_BACK', message: 'Rolled back.', fields: [] };

    it('passes when every subrequest succeeded, with the quota', () => {
      const headers = { 'sforce-limit-info': 'api-usage=1/100' };
      const body = {
        compositeResponse: [
          { httpStatusCode: 201, body: { id: 'x' } },
          { httpStatusCode: 200, body: [saved()] },
        ],
      };
      expect(json(200, body, headers)).toEqual({
        kind: 'ok',
        quota: { rule: 'daily_quota', remaining: 99, limit: 100 },
      });
    });

    it('reads the failed subrequest, not the ones rolled back after it', () => {
      const refused = { httpStatusCode: 400, body: failure('REQUIRED_FIELD_MISSING', 'Name is required.') };
      const got = composite(halted, refused);
      expect(got).toMatchObject({
        kind: 'error',
        error: { code: 'validation_failed' },
        diagnostic: { message: 'REQUIRED_FIELD_MISSING: Name is required.' },
      });
    });

    it('reads a failed subrequest by its own status', () => {
      const gone = { httpStatusCode: 404, body: failure('NOT_FOUND') };
      const denied = { httpStatusCode: 403, body: failure('INSUFFICIENT_ACCESS') };
      expect([composite(gone, halted), composite(halted, denied)]).toMatchObject([
        { error: { code: 'not_found' } },
        { error: { code: 'permission_denied' } },
      ]);
    });

    it('reads a refused record inside a collection answer that says 200', () => {
      const bad = { statusCode: 'INVALID_CROSS_REFERENCE_KEY', message: 'Bad contact.', fields: ['ContactId'] };
      const got = composite(halted, { httpStatusCode: 200, body: [saved(rolledBack), saved(bad)] });
      expect(got).toMatchObject({
        kind: 'error',
        error: { code: 'validation_failed' },
        diagnostic: { message: 'INVALID_CROSS_REFERENCE_KEY: Bad contact.' },
      });
    });

    it('reads a failure that only shows as rolled back as the first one', () => {
      const got = composite(halted, { httpStatusCode: 200, body: [saved(rolledBack)] });
      expect(got).toMatchObject({
        error: { code: 'validation_failed' },
        diagnostic: { message: 'PROCESSING_HALTED: Rolled back.' },
      });
    });

    it('reads a failed subrequest with a body it cannot read by its status alone', () => {
      expect(composite({ httpStatusCode: 404, body: null })).toMatchObject({ error: { code: 'not_found' } });
    });

    it('passes a success whose records only mention a composite answer', () => {
      expect(json(200, { totalSize: 1, records: [{ Name: 'compositeResponse' }] })).toEqual({ kind: 'ok' });
      expect(json(200, { compositeResponse: 'odd' })).toEqual({ kind: 'ok' });
    });
  });
});
