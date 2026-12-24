import { expect, test, vi } from 'vitest';
import { fail } from '../../../src/contract/outcome.js';
import type { DiagnosticEvent, Hooks } from '../../../src/contract/services.js';
import { createEnvironment } from '../../../src/runtime/environment.js';
import { finishFailure } from '../../../src/runtime/report.js';
import { fakeClock } from '@gimble/server/testkit';

const origin = { connectorId: 'example-crm', version: 'v2' };

function setUp(hooks: Hooks = {}) {
  const clock = fakeClock();
  const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { env: createEnvironment({ clock, logger, hooks }), clock, logger };
}

test('the words of the CRM go to the hook only: not to the log, and not to the application', async () => {
  const events: DiagnosticEvent[] = [];
  const { env, logger } = setUp({ onDiagnostic: (event) => void events.push(event) });
  const diagnostic = { code: 'E7', message: 'Jane Doe changed it' };
  const failure = { ...fail('conflict', 'It was changed.'), diagnostic };
  const { error } = await finishFailure({ env, origin, operation: 'deal.update' }, failure);
  expect(events).toMatchObject([{ vendorCode: 'E7', vendorMessage: 'Jane Doe changed it' }]);
  expect(logger.warn.mock.calls).toMatchObject([['call_failed', { vendorCode: 'E7', reference: error.reference }]]);
  // The reference is random base64url text, so only the whole message, which has spaces, is safe to look for.
  expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(diagnostic.message);
  expect(error).toEqual({
    ...fail('conflict', 'It was changed.').error,
    operation: 'deal.update',
    reference: error.reference,
  });
});

test('what a connector adds to an error does not reach the application', async () => {
  const { error: plain } = fail('conflict', 'It was changed.');
  const error = { ...plain, vendorCode: 'E7' };
  const finished = await finishFailure({ env: setUp().env, origin, operation: 'deal.update' }, { ok: false, error });
  expect(finished.error).toEqual({ ...plain, operation: 'deal.update', reference: finished.error.reference });
});

test('a bug is logged as an error, and an everyday answer for debugging only', async () => {
  const { env, logger } = setUp();
  await finishFailure({ env, origin, operation: 'deal.get' }, fail('internal', 'A bug.'));
  await finishFailure({ env, origin, operation: 'deal.get' }, fail('not_found', 'It is not there.'));
  expect(logger.error).toHaveBeenCalledOnce();
  expect(logger.debug).toHaveBeenCalledOnce();
  expect(logger.warn).not.toHaveBeenCalled();
});

test('a hook that throws is logged, and the call goes on', async () => {
  const { env, logger } = setUp({ onDiagnostic: () => Promise.reject(new Error('broken')) });
  const finished = await finishFailure({ env, origin, operation: 'deal.get' }, fail('not_found', 'It is not there.'));
  expect(finished.error.code).toBe('not_found');
  expect(logger.warn.mock.calls).toEqual([['hook_failed', { hook: 'onDiagnostic' }]]);
});

test('a hook that never ends is logged, and the call goes on', async () => {
  const { env, clock, logger } = setUp({ onDiagnostic: () => new Promise(() => undefined) });
  const finished = finishFailure({ env, origin, operation: 'deal.get' }, fail('not_found', 'It is not there.'));
  await clock.whenSleeping(5000);
  clock.advance(5000);
  expect((await finished).error.code).toBe('not_found');
  expect(logger.warn.mock.calls).toEqual([['hook_timed_out', { hook: 'onDiagnostic' }]]);
});
