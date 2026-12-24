import type { Attributes } from '../model/connection.js';
import type { WatchStep } from '../model/changes.js';
import type { ChangeKind, ChangeKinds, ObjectType } from '../model/operations.js';
import type { Instant } from '../model/primitives.js';
import type { CallContext } from './connector.js';
import type { Outcome } from './outcome.js';

/** A request that the CRM sent to the application. */
export interface IncomingRequest {
  readonly method: string;
  /** The whole address the CRM called. */
  readonly url: string;
  /** By name in lower case. */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** A change as a connector reads it. Core checks it against `RecordChange`. */
export interface VendorChange {
  /** The account the request names. A connector whose proof is `app` always gives it. */
  readonly tenantId?: string;
  readonly objectType: ObjectType;
  readonly id: string;
  readonly change: ChangeKind;
  readonly mergedInto?: string;
  readonly at?: string;
}

export interface StartInput {
  /** The address the CRM must call. It holds the id of the watch. */
  readonly address: string;
  /** Made by core for this watch. The CRM must send it back, or sign its requests with it. */
  readonly secret: string;
  readonly objectTypes: readonly ObjectType[];
}

export interface StartedWatch {
  /** When the CRM ends the watch by itself. Absent when it does not. */
  readonly endsAt?: Instant;
  /** What a person must do at the CRM, when no API can start the watch. */
  readonly steps?: readonly WatchStep[];
  /** What `stop` needs, such as the ids of the subscriptions. */
  readonly attributes: Attributes;
}

/** Changes that the CRM proves with a secret of the operator's app, whose subscriptions the operator sets up once. */
export interface AppChanges {
  readonly proof: 'app';
  /** The changes the CRM can report, by object. */
  readonly supports: ChangeKinds;
  /**
   * Checks where the request came from, then reads it. It sends nothing and never throws: a request without a valid
   * proof gives `permission_denied`, and one it cannot read gives `response_invalid`.
   */
  read: (request: IncomingRequest, input: { readonly now: number }) => Outcome<readonly VendorChange[]>;
}

/** Changes that the CRM proves with the secret of one watch, which the connector starts and stops. */
export interface WatchChanges {
  readonly proof: 'watch';
  /** The changes the CRM can report, by object. */
  readonly supports: ChangeKinds;
  /** Leaves nothing behind at the CRM when it fails. */
  start: (ctx: CallContext, input: StartInput) => Promise<Outcome<StartedWatch>>;
  /** Returns `not_found` when the watch is gone already. */
  stop: (ctx: CallContext, input: { readonly attributes: Attributes }) => Promise<Outcome<void>>;
  /** As in `AppChanges`, with the secret of the watch the request is for. */
  read: (
    request: IncomingRequest,
    input: { readonly now: number; readonly secret: string },
  ) => Outcome<readonly VendorChange[]>;
}

/** How a connector tells the application about changes, for every version of the vendor's API. */
export type ChangesHandler = AppChanges | WatchChanges;
