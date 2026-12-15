import type { z } from 'zod';
import { fail, type Failure, type Outcome } from '../contract/outcome.js';
import type { Issue } from '../model/errors.js';
import { describeIssues } from './describe.js';
import type { Environment } from './environment.js';
import { parseInput } from './parse.js';
import { type Origin, report } from './report.js';

/** Where the connector is asked for something. */
export interface Site {
  readonly env: Environment;
  readonly origin: Origin;
  readonly operation: string;
}

const mostPaths = 20;

const notUnderstood = fail('response_invalid', 'The answer of the CRM does not fit what Trailboss promises.');

/** Tells the operator about a failure, unless that was done before. */
export async function reported({ env, origin, operation }: Site, failure: Failure): Promise<Failure> {
  return { ok: false, error: await report(env, origin, operation, failure) };
}

/** The failure for a value of the connector that breaks the unified model. */
export async function badOutput(site: Site, issues: readonly Issue[]): Promise<Failure> {
  const paths = issues.slice(0, mostPaths).map(({ path }) => path);
  site.env.logger.error('output_invalid', { ...site.origin, operation: site.operation, paths: paths.join(', ') });
  return reported(site, { ...notUnderstood, diagnostic: { message: describeIssues(issues) } });
}

/** Checks what a connector function returned before anything else uses it. */
export async function received<T, Value>(
  site: Site,
  schema: z.ZodType<T, Value>,
  outcome: Outcome<Value>,
): Promise<Outcome<T>> {
  if (!outcome.ok) return reported(site, outcome);
  const checked = parseInput(outcome.value, schema);
  return checked.ok ? checked : badOutput(site, checked.issues);
}
