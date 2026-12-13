# Architecture

## 1. Packages

npm workspaces in one repo. Each package is versioned and published on its own.

| Package | Folder | Contents |
|---|---|---|
| `gimble` | `packages/core` | Unified model (schemas and types), runtime (registry, connections, auth coordination, HTTP, limits, retries, pagination), field metadata and custom field conversion, `MemoryStore`. Runtime dependency: `zod` only. |
| `@gimble/testkit` | `packages/testkit` | Mock fetch, fake clock, fixture loader, and the connector contract suite. Published, so third parties can build and verify their own connectors. Depends on `gimble`. |
| `@gimble/salesforce` | `packages/salesforce` | Connector for Salesforce Sales Cloud (REST API). |
| `@gimble/hubspot` | `packages/hubspot` | Connector for HubSpot CRM. |
| `@gimble/dynamics-365` | `packages/dynamics-365` | Connector for Microsoft Dynamics 365 Sales (Dataverse Web API). |
| `@gimble/pipedrive` | `packages/pipedrive` | Connector for Pipedrive. |
| `@gimble/zoho-crm` | `packages/zoho-crm` | Connector for Zoho CRM. |
| `@gimble/freshsales` | `packages/freshsales` | Connector for Freshsales (Freshworks CRM). |

Connectors depend on `gimble` as a peer dependency, so a host has one copy of core and of zod.

Core is published under the unscoped npm name `gimble`. Every other package is published in the `@gimble` npm scope,
which the npm organization `gimble` owns.

`examples/` holds three tiny consumer projects (TypeScript, JavaScript ESM, JavaScript CommonJS) that import the
built packages. They are test fixtures for packaging, not documentation.

## 2. Layers inside core

Lower layers never import higher ones.

1. `model/`: zod schemas and inferred types of the unified model, primitives (ids, money, decimals, dates), the
   error model, the result type. No I/O. Pure.
2. `contract/`: the connector interface, manifest schema, auth interfaces, request and response types connectors
   use. Types and schemas only.
3. `fields/`: pure functions for field definitions and custom field values: checking values against definitions,
   normalizing search keys (section 6). No I/O.
4. `runtime/`: HTTP client, retry policy, limiter, clock, ids, logger, store interface and `MemoryStore`, grant
   refresh coordination, registry of targets, the setup loop, the `Crm` factory, pagination, field definition cache.
5. `index.ts`: the public API. `createGimble()` and the exported types and schemas.

## 3. Runtime objects

The rule everything in this section serves: for any correctly written client of the unified interface, the connector
behind a connection can be swapped and the client still works 100% with whatever the new one supports, with no
change to its code.

There are two audiences, with separate interfaces:

- The operator wires Gimble up: `createGimble`, `gimble.operator`, the logger and the hooks. Only here may a vendor,
  a connector option or an API version be named.
- The client is all other application code: `gimble.targets()`, `gimble.connections` and the `Crm` object. Nothing
  here names or reveals the vendor, except the labels people read.

### 3.1 Gimble instance

```ts
const gimble = createGimble({
  targets: {                                             // keys are chosen by the operator
    'hubspot': hubspot({ clientId, clientSecret }),
    'salesforce': salesforce({ clientId, clientSecret }),
    'salesforce-sandbox': salesforce({ clientId, clientSecret, loginHost: sandboxLoginHost }),
    'pipedrive': pipedrive(),
  },
  store,                 // GimbleStore, implemented by the host over its database
  fetch,                 // optional; defaults to globalThis.fetch
  clock,                 // optional; defaults to the system clock
  limiter,               // optional; defaults to the in-memory limiter
  logger,                // optional; defaults to no-op
  hooks,                 // optional; onGrantStatusChange, onRequest, onDiagnostic
  fieldCacheTtlMs,       // optional; default 600000 (section 6.1)
});
```

- `createGimble` validates its options with zod and throws `GimbleUsageError` on invalid options. That is the only
  place construction can throw.
- A target is one configured connector under a key. One connector may be registered under several keys with different
  options. Target keys are stored on connections, so the operator keeps them stable.
- App credentials (client id, client secret, keys) are passed to each connector factory by the host. Gimble never
  stores them and never logs them.

### 3.2 Grant and connection

Two records, because some vendors issue one token per CRM account and others one token per user that can reach
several accounts.

- A grant is one set of credentials from one authorization: an OAuth token set (access token, refresh token, expiry
  times) or an API key. Refresh happens per grant; API key grants never refresh.
- A connection is one CRM account (tenant: an org, portal, instance or company domain) reached through one grant. A
  host addresses all data calls by connection id.
- The manifest declares `tenancy: 'many_per_grant' | 'one_per_grant'`. Which vendor is which is recorded in
  `connectors.md`.
- Connection ids and grant ids are created by core.
- Every connection belongs to one customer of the host: `customerId`, an opaque string the host chooses. A customer
  has any number of connections, to any mix of targets, including several to the same target. Every client call takes
  `customerId`, and a connection of another customer returns `not_found`. The host takes `customerId` from its own
  authenticated session.

### 3.3 Store

The host owns persistence. Core defines the interface and ships `MemoryStore` for tests and examples.

```ts
interface GimbleStore {
  getGrant(grantId: GrantId): Promise<GrantRecord | undefined>;
  // expectedVersion null means "must not exist yet". Returns 'conflict' when the stored version differs.
  putGrant(record: GrantRecord, expectedVersion: number | null): Promise<'ok' | 'conflict'>;
  deleteGrant(grantId: GrantId): Promise<void>;
  getConnection(connectionId: ConnectionId): Promise<ConnectionRecord | undefined>;
  putConnection(record: ConnectionRecord): Promise<void>;
  deleteConnection(connectionId: ConnectionId): Promise<void>;
  listConnectionsByGrant(grantId: GrantId): Promise<readonly ConnectionRecord[]>;
  listConnectionsByCustomer(customerId: CustomerId): Promise<readonly ConnectionRecord[]>;
  // Unfinished setups (section 3.5).
  putSetup(record: SetupRecord): Promise<void>;
  getSetup(setupId: SetupId): Promise<SetupRecord | undefined>;
  // Reads and deletes in one atomic step, so a setup step can be used only once.
  takeSetup(setupId: SetupId): Promise<SetupRecord | undefined>;
}
```

- `GrantRecord`, `ConnectionRecord` and `SetupRecord` are zod schemas in `model/`. Core validates every record it reads from the
  store, since the store is host code.
- Credentials are secrets. The docs tell hosts to encrypt them at rest. Core never logs them; the logger interface
  takes only string, number and boolean fields, and core never passes a credential into it.

### 3.4 Token refresh coordination

Some vendors rotate refresh tokens: the old one dies when a new one is issued (which ones is recorded in
`connectors.md`). If two processes refresh the same grant at once, one of them can destroy the other's token and the
grant is lost. Core runs the same coordination for every OAuth grant, rotating or not, so a connector's rotation
behavior never changes core's code path. Core prevents that with a lease in the grant record, claimed
by compare-and-set.

Algorithm, per call that needs an access token:

1. Read the grant. If the access token is valid for more than the skew (default 120 s), use it.
2. Within one process, at most one refresh per grant runs at a time; other callers await the same promise.
3. If another holder's lease is present and not expired, wait for the grant's version to change, re-reading the
   store with backoff, then go to 1. The version change is the signal; lease expiry exists only to recover from a
   crashed holder.
4. Claim the lease: write the record with `refreshLease { holder, expiresAt }` at version + 1, expecting the version
   read. On conflict, go to 1.
5. Call the connector's `refresh`.
6. On success, write the new credentials and clear the lease at version + 2, expecting version + 1.
7. On a definitive failure (the vendor says the grant is invalid), write status `reauthorization_required`, clear
   the lease, fire `onGrantStatusChange`, and return error `auth_required`.
8. On a transient failure, clear the lease and return a retryable error.

Invariants, enforced when options are validated:

- The refresh HTTP timeout is shorter than half the lease duration (defaults: timeout 20 s, lease 60 s), so a live
  holder never loses its lease mid-refresh.
- The lease holder id is unique per process and per call (random id from the injected id source).

### 3.5 Connections (client view)

```ts
interface Gimble {
  targets(): readonly { readonly key: string; readonly label: string }[];
  readonly connections: {
    create(i: { customerId: string; target: string; label: string; returnUrl: string }): Promise<Result<SetupStep>>;
    submit(i: {
      customerId: string; setupId: string; values: Readonly<Record<string, string>>;
    }): Promise<Result<SetupStep>>;
    returned(i: { customerId: string; params: Readonly<Record<string, string>> }): Promise<Result<SetupStep>>;
    reconnect(i: { customerId: string; connectionId: string; returnUrl: string }): Promise<Result<SetupStep>>;
    list(i: { customerId: string }): Promise<Result<readonly ConnectionInfo[]>>;
    open(i: { customerId: string; connectionId: string }): Promise<Result<Crm>>;
    remove(i: { customerId: string; connectionId: string }): Promise<Result<void>>;
  };
  readonly operator: GimbleOperator;                     // section 3.7
}
```

`SetupStep`, `InputField` and `ConnectionInfo` are in `unified-model.md` section 10. Connections are created at run
time, as data. Every target is set up through the same loop:

1. `create` returns the first step.
2. `form`: the host shows the listed inputs and passes the answers to `submit`.
3. `redirect`: the host sends the user's browser to `url`. When the browser comes back to `returnUrl`, the host passes
   the query parameters to `returned`.
4. Steps repeat until `ready`, which carries the new connection.

Core owns the loop; the connector only states its inputs and interprets the answers (`connector-contract.md`
section 3):

- When the connector has inputs, the first step is a form. Invalid answers return `validation_failed` with the input
  key in each issue's path, and the same `setupId` stays usable.
- Core creates the OAuth state and the PKCE verifier and keeps them in the `SetupRecord`. The state is the setup id, a
  random value of at least 128 bits. Every step is bound to its `customerId`, can be completed once, and expires after
  30 minutes. An unknown, used, expired or other customer's setup returns `not_found`.
- When one authorization reaches several accounts, the next step is a form with one `choice` input listing them. One
  setup makes one connection.
- `reconnect` runs the same loop for an existing connection and keeps its id. If the user signs in to a different
  account, it returns `validation_failed` and the connection is unchanged.
- `remove` deletes the connection, and revokes and deletes its grant when it was the last connection using it.
- `targets()` labels are for the person choosing. `ConnectionInfo` does not say which target a connection uses.

### 3.6 The `Crm` object (client view)

`connections.open` is the factory. It reads the connection, finds its target and connector version, assembles
them, and returns a `Crm`. The type is the same for every connection, and nothing on it tells which connector is
behind it.

```ts
const opened = await gimble.connections.open({ customerId, connectionId });
if (!opened.ok) return opened;
const crm = opened.value;
const page = await crm.contacts.list({ modifiedSince, pageSize: 100 });
for await (const deal of crm.deals.all({ modifiedSince })) { if (!deal.ok) return deal; /* ... */ }
const found = await crm.contacts.search({ field: 'email', value: 'pat@example.com' });
const created = await crm.deals.create({ name, amount: { amount: '5000', currency: 'USD' }, customFields });
const fields = await crm.fields.list('deal');            // standard and custom field definitions
const caps = await crm.capabilities();
```

```ts
interface ObjectApi<R, C, U> {
  list(query?: ListQuery): Promise<Result<Page<R>>>;
  all(query?: Omit<ListQuery, 'cursor'>): AsyncIterable<Result<R>>;   // ends after the first error
  get(id: RemoteId, options?: ReadOptions): Promise<Result<R>>;
  create(input: C): Promise<Result<R>>;
  update(id: RemoteId, changes: U, options?: UpdateOptions): Promise<Result<R>>;
  delete(id: RemoteId, options?: UpdateOptions): Promise<Result<void>>;
  search(query: SearchQuery): Promise<Result<Page<R>>>;
  listDeleted(query: { since: Instant; cursor?: string }): Promise<Result<Page<DeletedRecord>>>;
}
interface LeadApi extends ObjectApi<Lead, LeadCreate, LeadUpdate> {
  convert(id: RemoteId, input: LeadConvert): Promise<Result<LeadConvertResult>>;
}

interface Crm {
  readonly users: ObjectApi<User, never, never>;
  readonly companies: ObjectApi<Company, CompanyCreate, CompanyUpdate>;
  readonly contacts: ObjectApi<Contact, ContactCreate, ContactUpdate>;
  readonly leads: LeadApi;                               // ObjectApi plus convert
  readonly deals: ObjectApi<Deal, DealCreate, DealUpdate>;
  readonly pipelines: ObjectApi<Pipeline, never, never>;
  readonly tasks: ObjectApi<Task, TaskCreate, TaskUpdate>;
  readonly calls: ObjectApi<Call, CallCreate, CallUpdate>;
  readonly meetings: ObjectApi<Meeting, MeetingCreate, MeetingUpdate>;
  readonly notes: ObjectApi<Note, NoteCreate, NoteUpdate>;
  readonly emails: ObjectApi<LoggedEmail, LoggedEmailCreate, LoggedEmailUpdate>;
  readonly fields: {
    list(objectType: ObjectType): Promise<Result<readonly FieldDefinition[]>>;
    refresh(objectType: ObjectType): void;
  };
  capabilities(): Promise<Result<Capabilities>>;
  limits(): Promise<Result<readonly QuotaReading[]>>;    // the last known remaining quota; empty when not known
}
```

- `Crm` has `users`, `companies`, `contacts`, `leads`, `deals`, `pipelines`, `tasks`, `calls`, `meetings`, `notes`,
  `emails`, `fields`, `capabilities()` and `limits()`. All are always present.
- Every object type has the same operation set: `list`, `all` (async iterator over every page), `get`, `create`,
  `update`, `delete`, `search`, `listDeleted`. Leads also have `convert`. Every method always exists. One the
  connector does not support returns `unsupported` before anything is sent.
- `capabilities()` says beforehand, in data, which operations and which fields work on this connection. What it lists
  works. What it does not list returns `unsupported`, never a silent no-op: a write that names a field the connection
  cannot write returns `unsupported` with that field in `issues`.
- There is no way to call the vendor's API directly and no raw vendor record. When the interface lacks something, it
  is added in generic terms (spec change) or reported as unsupported.
- Every call validates its input with the unified write schema before anything goes out, so plain JavaScript callers
  get the same protection as TypeScript callers. Invalid input returns `validation_failed` with paths.
- Every value a connector returns is validated against the unified read schema before the client sees it. A failure
  returns `response_invalid`; the connector, object and path go to the operator's log at error level.
- Every call reads the connection again, so a removed connection stops working at once, even through a `Crm` that was
  opened before.

### 3.7 Connector versions and the operator interface

A vendor can have several API versions live at once. A connector ships one adapter per supported version, and each
adapter maps to the same unified model. A version is a named, tested set: one adapter may use different vendor API
versions for different objects.

- The version's name is stored on the connection when it is created, from the connector's default or the target's
  `defaultVersion` option. The stored version decides every later call, so connections move one at a time.
- Record ids, field keys and the meaning of values are the same in every version of one connector. Where the vendor
  changes them, the connector translates.
- A cursor carries the version that made it, and is finished by that version even after the connection moves.
- Removing a version from a connector is a breaking release of that connector.

```ts
// The stored record: customer, target, connector, version and limits. It holds no credentials.
type OperatorConnection = ConnectionRecord;

interface GimbleOperator {
  connection(connectionId: string): Promise<Result<OperatorConnection>>;
  updateConnection(i: {
    connectionId: string; version?: string; limits?: readonly LimitRule[];
  }): Promise<Result<OperatorConnection>>;
}
```

## 4. HTTP, retries, limits

### 4.1 Who does what

- The connector builds each vendor request (method, URL, headers, body) and interprets each vendor response: it
  supplies a `classify(response)` function that returns ok, retryable (with a delay if the vendor gave one), or a
  unified error. The vendor's language stays in the connector.
- Core sends the request: adds the bearer token, applies the limiter, the timeout and the abort signal, retries
  what `classify` marks retryable under core's policy, records `onRequest` metrics, and turns network failures into
  `unavailable` or `timeout`.

### 4.2 Retry policy (core)

- Up to 4 attempts. Delay: exponential from 500 ms, capped at 30 s, full jitter (random source injected).
- A vendor delay (`Retry-After` or equivalent) wins over the computed delay. If it is longer than 120 s, core does not
  sleep; it returns `rate_limited` or `quota_exhausted` with `retryAfterMs`, and the host decides.
- Requests are retried only when the connector marks them safe: reads always; writes only when the connector sent
  an idempotency key the vendor honors.
- A `401` on a request with an OAuth grant triggers one forced refresh of the grant and one retry of the request,
  through the coordination in 3.4. A `401` with an API key grant marks the grant `reauthorization_required` and
  returns `auth_required`.

### 4.3 Limiter

- Connectors declare limit rules in their manifest: `{ scope: 'tenant' | 'grant' | 'app', kind: 'rate', limit,
  windowMs }` or `{ scope, kind: 'concurrency', limit }`. Daily quotas are declared for documentation and are not
  enforced by waiting; the vendor's quota response maps to `quota_exhausted`.
- The default limiter is in memory: a sliding window per rate rule and a semaphore per concurrency rule, keyed by
  connector, scope and scope id. A rule with `operations` applies only to requests with one of those operation names,
  in addition to the rules without `operations`.
- The limiter is an interface. A host running many processes can supply a shared one (for example backed by its
  database or cache).
- The operator can override a connection's limits (`operator.updateConnection`), because some vendors'
  limits depend on the customer's plan or edition (recorded per vendor in `connectors.md`).
- Where a vendor reports remaining quota in response headers, the connector's `classify` passes it on and core
  records it on the connection's limiter state, so a client can read `crm.limits()` before a large sync.
- A request waiting for the limiter respects its abort signal and its timeout.

### 4.4 Clock, ids, randomness

The clock (`now`, `sleep(ms, signal)`), the id source and the random source are injected. Tests use the fake clock
from the testkit and never wait in real time.

## 5. Pagination and sync

- A connector's `list` returns `{ items, nextCursor? }`. The cursor is an opaque string the connector encodes (page
  number, offset, vendor token).
- Core's `all()` loops until there is no cursor. A cursor that repeats, or more pages than `maxPages` (default
  10,000), ends the loop with error `internal`, so a vendor bug cannot loop forever.
- `modifiedSince` contract: the result includes every record changed at or after that instant, and may include
  older ones. A connector widens the filter to the vendor's precision (for example a whole day) rather than miss
  records. Hosts upsert by id.
- Each object's capability says whether modified-since is `reliable`, `best_effort` (vendor documents cases that do
  not update the timestamp), or `none`.
- `listDeleted({ since })` returns `{ id, deletedAt? }` records where the vendor exposes deletions. Where it does not,
  the capability is absent and hosts reconcile with a full list.
- Merges are deletions too: when a vendor merges two records, the losing id is reported by `listDeleted` with
  `mergedInto` set where the vendor exposes it.

### 5.1 Search

- `search({ field, value })` finds records by exact match on one indexed field. Version 1 supports `email` and
  `phone` on contacts and leads, `domain` and `name` on companies, and `name` on deals. Each object's capability
  lists the fields its connector supports.
- Vendors match differently (case, phone formats, eventual consistency of search indexes). The connector filters
  the vendor's result to exact matches by core's rules before returning it: emails compare case-insensitively,
  phones compare by digits only, domains compare without `www.` and case-insensitively, names compare exactly after
  trimming.
- Search results may lag behind writes on vendors whose search index is eventually consistent. The capability marks
  those `eventual`, and the docs tell hosts not to search for a record they just created.
- Free-text and multi-field queries are not in version 1.

## 6. Fields and custom fields

Every CRM lets its customers add fields, and most customers rely on them. Custom fields are part of version 1, not
an extension.

### 6.1 Field definitions

- `crm.fields.list(objectType)` returns `FieldDefinition`s (schema in `unified-model.md` section 7) for the
  standard and custom fields of that object in that tenant: key, label, type, whether it is custom, required,
  read-only, and the options of enum fields.
- `key` is an opaque, stable string the connector assigns (usually the vendor's own API name for the field). It never
  changes when an admin renames the label or when the connection moves to another connector version. Clients find keys
  through `crm.fields.list` and store them; they never write one into code or read meaning from it.
- Core caches definitions per connection and object type for `fieldCacheTtlMs` (default 10 minutes) in memory.
  `crm.fields.refresh(objectType)` drops the cache entry. A write that the vendor rejects because of an unknown
  field drops the entry too, so the next call sees the admin's change.

### 6.2 Values

- Each unified record has `customFields: Readonly<Record<string, CustomFieldValue>>`, keyed by field key.
  `CustomFieldValue` is a discriminated union by field type (text, number, boolean, date, datetime, enum,
  multi_enum, money, reference, and others in the schema).
- The connector converts each vendor value to the unified value for its type (for example a vendor's
  semicolon-joined multi-select string becomes a list of option keys). Core's pure functions in `fields/` then check
  every value against its definition before the host sees it.
- Standard vendor fields that the unified model has no slot for also come through `customFields`, with
  `custom: false` in their definition. A field whose type the model cannot express has type `unsupported` in its
  definition and no value in records, so a client can see that it exists and is not available.
- On write, core checks the host's `customFields` against the definitions before any vendor call: an unknown key, a
  read-only field, a value of the wrong type, or an enum option that does not exist returns `validation_failed` with
  the field key in the path.
- `list` and `get` accept `fields?: readonly string[]` to request only some custom fields, for vendors where asking
  for every field is slow or limited. Without it, every field is returned.

## 7. Errors

Expected outcomes return `Result<T>`:

```ts
type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: GimbleError };
```

`GimbleError` and its codes are in `unified-model.md` section 9. An error says what happened in Gimble's terms only. It
carries a `reference`, and the vendor's side of the story goes to the operator under the same reference (section 8).

Throws are reserved for:

- `GimbleUsageError`: the caller broke a rule the types state (invalid options to `createGimble`, a connector that fails the
  registration checks).
- Bugs. Core catches nothing it cannot classify.

## 8. Logging and hooks

- Logger: `debug`, `info`, `warn`, `error`, each `(event: string, fields: Readonly<Record<string, string | number |
  boolean>>)`. Events are stable snake_case names (for example `grant_refresh_failed`).
- `onRequest({ connectorId, connectionId, operation, status, attempt, durationMs })` for metrics.
- `onGrantStatusChange({ grantId, connectorId, from, to })` so the host can ask its user to reconnect.
- `onDiagnostic({ reference, connectorId, version, connectionId, operation, vendorStatus, vendorCode, vendorMessage })`
  for every failed vendor call. The logger gets the same event without `vendorMessage`, because vendors can echo
  customer data in messages; an operator who wants the message handles the hook.
- Logs and hooks are for operators. The docs tell hosts not to feed them back into client code.
- Hooks are awaited with a timeout and their failures are logged, never propagated into the data call.

## 9. Webhooks (later milestone)

Each connector will offer `webhooks.verify(headers, rawBody, secret)` returning unified change events
(`{ connectionHint, objectType, id, change: 'created' | 'updated' | 'deleted' | 'merged' }`), and where the vendor
allows it by API, `webhooks.subscribe` and `webhooks.unsubscribe` per connection. Hosts use events as a trigger to
fetch with `get` or sync with `modifiedSince`, never as the data itself. Not in version 1.

The same swap rule applies: the host passes every webhook request to one Gimble call, which finds the target and the
connection and returns unified events. The client never sees the connector's `verify` or a vendor payload.
