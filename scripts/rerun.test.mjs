import { describe, expect, it } from 'vitest';
import { MAX_ATTEMPTS, RUNNER_LOST, rerunDecision } from './rerun.mjs';

const lost = (name) => ({ name, annotations: [`${RUNNER_LOST} within the time limit.`] });
const own = (name) => ({ name, annotations: ['Process completed with exit code 1.'] });

describe('rerunDecision', () => {
  it('reruns when every failed job lost its runner', () => {
    expect(rerunDecision([lost('check'), lost('audit')], 1)).toEqual({
      rerun: true,
      reason: 'GitHub found no runner for: check, audit',
    });
  });

  it('stops when any job failed on its own', () => {
    expect(rerunDecision([lost('check'), own('audit')], 1)).toEqual({
      rerun: false,
      reason: 'audit failed on its own',
    });
  });

  it('stops when a job has no annotation at all', () => {
    expect(rerunDecision([{ name: 'check', annotations: [] }], 1).rerun).toBe(false);
  });

  it('stops when no job failed', () => {
    expect(rerunDecision([], 1).rerun).toBe(false);
  });

  it('stops after the last attempt', () => {
    expect(rerunDecision([lost('check')], MAX_ATTEMPTS - 1).rerun).toBe(true);
    expect(rerunDecision([lost('check')], MAX_ATTEMPTS)).toEqual({
      rerun: false,
      reason: `the run has had ${String(MAX_ATTEMPTS)} attempts`,
    });
  });

  it('matches the annotation only at its start', () => {
    expect(rerunDecision([{ name: 'check', annotations: [`Note: ${RUNNER_LOST}`] }], 1).rerun).toBe(false);
  });
});
