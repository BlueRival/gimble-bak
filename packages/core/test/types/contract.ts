// Compiled, never run: it fails the type check when two parts of the connector contract stop agreeing.
import type { ConnectorManifest, SetupPlan } from '../../src/connector.js';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;

/** A manifest can declare exactly the ways to sign in that setup can run. */
export type GrantsMatchPlans = Assert<Equal<ConnectorManifest['grantTypes'][number], SetupPlan['kind']>>;
