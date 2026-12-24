// What the author of a connector needs besides the model. Applications import from the main entry.
export * from './contract/changes.js';
export * from './contract/connector.js';
export * from './contract/http.js';
export type { JsonObject, JsonValue } from './contract/json.js';
export {
  type CreateOf,
  type RecordOf,
  type UnifiedField,
  type UpdateOf,
  optionalFields,
  unifiedFields,
} from './contract/objects.js';
export * from './contract/outcome.js';
export type { Clock, LogFields, Logger } from './contract/services.js';
export { UsageError } from './contract/usage-error.js';
export * from './fields/normalize.js';
export { Attributes, Credentials, SignedIn, TenantSummary } from './model/connection.js';
export { decodeCursor, encodeCursor } from './runtime/cursor.js';
export { pollJob } from './runtime/poll.js';
export { sameSecret } from './runtime/secret.js';
/** The clock Gimble uses when none is passed in: the system time and real timers. */
export { systemClock } from './runtime/environment.js';
/** Parses JSON text, such as an error body in `classify`, through a schema of the vendor's shape. */
export { type Parsed, parseJson } from './runtime/parse.js';
