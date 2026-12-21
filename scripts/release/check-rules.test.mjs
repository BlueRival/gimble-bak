import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { checksVerdict } from './check-rules.mjs';
import { main } from './checks.mjs';

const SINCE = '2026-12-21T18:00:00Z';
const BEFORE = '2026-12-21T17:50:00Z';
const AFTER = '2026-12-21T18:05:00Z';
const runLink = (run) => `https://github.com/acme/widgets/actions/runs/${run}/job/9`;
const check = (name, bucket, startedAt = AFTER, link = runLink('101')) => ({ name, bucket, startedAt, link });

describe('checksVerdict', () => {
  it('merges when every check passed or was skipped', () => {
    assert.deepEqual(checksVerdict([check('test', 'pass'), check('docs', 'skipping')], SINCE, false), {
      verdict: 'pass',
    });
  });

  it('waits while a check is pending or cancelled, and before any check reports', () => {
    assert.deepEqual(checksVerdict([check('test', 'pending')], SINCE, false), { verdict: 'wait' });
    assert.deepEqual(checksVerdict([check('test', 'cancel')], SINCE, false), { verdict: 'wait' });
    assert.deepEqual(checksVerdict([], SINCE, false), { verdict: 'wait' });
  });

  it('ends the turn on a failure from this turn', () => {
    assert.deepEqual(checksVerdict([check('test', 'fail'), check('lint', 'pass')], SINCE, false), {
      verdict: 'failed',
      names: ['test'],
    });
  });

  it('runs a failure from an earlier turn again, once per workflow run', () => {
    const checks = [
      check('test', 'fail', BEFORE, runLink('7')),
      check('lint', 'fail', BEFORE, runLink('7')),
      check('build', 'fail', BEFORE, runLink('8')),
    ];
    assert.deepEqual(checksVerdict(checks, SINCE, false), { verdict: 'rerun', runs: ['7', '8'] });
  });

  it('waits for the new result after running an old failure again', () => {
    assert.deepEqual(checksVerdict([check('test', 'fail', BEFORE)], SINCE, true), { verdict: 'wait' });
  });

  it('ends the turn when the run started again fails too', () => {
    assert.deepEqual(checksVerdict([check('test', 'fail', AFTER)], SINCE, true), {
      verdict: 'failed',
      names: ['test'],
    });
  });

  it('ends the turn on an old failure that is not a workflow run, before and after a rerun', () => {
    const outside = check('scan', 'fail', BEFORE, 'https://example.com/scan/5');
    const old = check('test', 'fail', BEFORE);
    assert.deepEqual(checksVerdict([outside, old], SINCE, false), { verdict: 'failed', names: ['scan'] });
    assert.deepEqual(checksVerdict([outside, old], SINCE, true), { verdict: 'failed', names: ['scan'] });
  });

  it('a failure from this turn wins over an old one', () => {
    assert.deepEqual(checksVerdict([check('test', 'fail', BEFORE), check('lint', 'fail')], SINCE, false), {
      verdict: 'failed',
      names: ['lint'],
    });
  });
});

describe('checks command', () => {
  const env = (checks, rerun = 'false') => ({ CHECKS: JSON.stringify(checks), SINCE, RERUN: rerun });

  it('prints pass, wait, failed with names, or rerun with run ids', () => {
    assert.equal(main(env([check('test', 'pass')])), 'pass');
    assert.equal(main(env([])), 'wait');
    assert.equal(main(env([check('test', 'fail'), check('lint', 'fail')])), 'failed: test, lint');
    assert.equal(
      main(env([check('test', 'fail', BEFORE, runLink('7')), check('b', 'fail', BEFORE, runLink('8'))])),
      'rerun: 7 8',
    );
  });

  it('refuses input that is not valid', () => {
    assert.throws(() => main({ ...env([]), RERUN: 'maybe' }), /RERUN/u);
    assert.throws(() => main({ ...env([]), SINCE: 'yesterday' }), /SINCE/u);
    assert.throws(() => main({ ...env([]), CHECKS: '[{"name":1}]' }), /CHECKS/u);
    assert.throws(() => main({ SINCE, RERUN: 'false' }), /CHECKS/u);
  });
});
