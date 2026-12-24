# Connector contract

The only interface between `@gimble/server` and a connector. Core imports no connector; a connector imports only the
public exports of core (`@gimble/server` and `@gimble/server/connector`). Everything here lives in core's `contract/`
layer.

Every connector implements this one interface, with no additions. Core treats every connector the same way and never
asks which one it has. A connector package exports its connector, its options schema and nothing else. Vendor names,
types, codes and versions stay inside the connector package; what leaves it is the unified model, the features data
below, and diagnostics for the operator.

## 1. Connector

Each connector package exports one `Connector`, under the vendor's name, and the schema and type `Options`. The
connector is a constant with no state. The application passes it to the functions of `@gimble/server` together with the
options (architecture 3.1).

```ts
// in @gimble/hubspot
export const hubspot: Connector;
export const Options = z
  .object({
    clientId: z.string().min(1),
    clientSecret: z.string().min(1),
    scopes: z.array(z.string()).readonly().optional(), // defaults to what the supported operations need
    defaultVersion: z.enum(versionNames).optional(), // for new connections; defaults to the connector's own
    timeoutMs: z.number().int().positive().optional(),
  })
  .readonly();
// A connector whose vendor offers both OAuth and API keys makes clientId and clientSecret optional. Without them its
// setup inputs ask for an API key, or for the customer's own OAuth app.
```

```ts
export interface Connector {
  readonly manifest: ConnectorManifest;
  // Checks the options with the connector's own schema and returns the parts built with them. Pure: no I/O and
  // nothing kept. Throws UsageError on invalid options. Core calls it once per connect or setup call.
  configure(options: JsonObject): ConfiguredConnector;
}

export interface ConfiguredConnector {
  readonly setup: ConnectorSetup;
  readonly auth: ConnectorAuth;
  readonly versions: Readonly<Record<string, ConnectorVersion>>; // one adapter per supported version, by name
  readonly defaultVersion: string; // a key of `versions`
  readonly changes?: ChangesHandler; // section 11; absent when the vendor cannot report changes
}

// One adapter. Everything that can differ between the vendor's API versions is in here (architecture 3.7).
export interface ConnectorVersion {
  readonly features: ObjectFeatures; // section 2
  readonly objects: ObjectHandlers; // section 4
  readonly fields: FieldsHandler; // section 4
  // Narrows `features` for one connection whose plan, edition or permissions allow less. It can only remove.
  // Absent when every connection gets the same features. Cached with the field definitions.
  narrow?(ctx: CallContext, features: ObjectFeatures): Promise<Outcome<ObjectFeatures>>;
}
```

### 1.1 What connector functions return

```ts
export type Outcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ClassifiedError; readonly diagnostic?: VendorDiagnostic };

// The half the application sees. Core adds reference, connectionId and operation.
export type ClassifiedError = Omit<CrmError, 'reference' | 'connectionId' | 'operation'>
  & { readonly reference?: string };
// The half only the operator sees (architecture section 8).
export interface VendorDiagnostic { readonly code?: string; readonly message?: string }

// Builds a failed outcome. retryable is false unless `details` says otherwise.
export function fail(code: ErrorCode, message: string, details?: ...): Failure;
```

A connector never makes a `reference`. Core sets one on every error its HTTP client returns, when it reports the
vendor's side to the operator, so that a connector can return that error as it is and it is not reported twice. Core
gives every other error its reference when the call ends. A connector function that throws has a bug: core lets the
error through.

## 2. Manifest

Plain data, a zod schema in core. The testkit checks it against the handlers (section 8).

```ts
export const ConnectorManifest = z
  .object({
    id: ConnectorId,
    displayName: z.string().min(1), // default label, for people
    tenancy: z.enum(['one_per_grant', 'many_per_grant']),
    // The ways to sign in that setup can run: the kinds of SetupPlan (section 3). A new one is added to both together.
    grantTypes: z.array(z.enum(['authorization_code', 'api_key'])).readonly(),
    pkce: z.boolean(),
    refreshTokenRotation: z.enum(['every_refresh', 'periodic', 'none', 'unknown']),
    // Hosts this connector may send credentials to. An entry is an exact host ("api.example.com") or a suffix
    // starting with "*." ("*.example.com", which does not match "example.com" itself). https only.
    allowedHosts: z.array(z.string().regex(hostPattern)).min(1).readonly(),
    limits: z.array(LimitRule).readonly(),
  })
  .readonly();

// What each object supports in one connector version: ObjectCapabilities (unified-model.md section 8) without
// `operations`.
export const FieldFeature = FieldCapability.unwrap()
  .extend({ writtenThrough: z.string().optional() }) // a unified field of the same object
  .readonly();
export type ObjectFeature = Omit<ObjectCapabilities, 'operations' | 'fields'> & {
  readonly fields: Readonly<Record<string, FieldFeature>>;
};
// ObjectFeature with exactly the unified fields of one object type. A connector types its features with it, so the
// compiler refuses a missing or unknown field, and a `writtenThrough` that is not a field of the object.
export type FeatureOf<K extends ObjectType> = Omit<ObjectFeature, 'fields'> & {
  readonly fields: Readonly<Record<UnifiedField<K>, FieldFeature & { readonly writtenThrough?: UnifiedField<K> }>>;
};
export type ObjectFeatures = { readonly [K in ObjectType]?: FeatureOf<K> };
```

Operations are not listed in the features. They are derived from which handler methods exist (section 4), so the two can
never disagree. `capabilities()` is built from the connection's version: its features, narrowed for the connection, plus
the derived operations, less any unified field the tenant's field definitions mark read-only (all of them, when it is
made of several). A write is listed when some field can be written by it. For `update`, a custom field counts too: when
`customFields` is true and the tenant has a definition that is not read-only and backs no unified field, `update` is
listed even if no unified field can be written by an update. A call checked before the definitions are looked up is
refused only for what no definitions could allow; the check with the definitions decides. A field whose vendor field
cannot be written, but which the connector writes through the vendor field of another unified field (a task's `done`
through its `taskStatus`), names that field in `writtenThrough`; core then narrows it by the definitions of that field
in place of its own, and leaves `writtenThrough` out of `capabilities()`. The testkit reports a `writtenThrough` that is
not a unified field of the object. Core refuses what is not listed with `unsupported`, so a handler is never called for
it. The one exception is a field listed as `writable: 'never'` given at its empty value (`false` or an empty list),
which core lets through, because a schema requires it; the handler writes nothing for it. The vendor limits and oddities
that capabilities cannot express go in the connector's README, for operators.

## 3. Setup and auth

```ts
export interface ConnectorSetup {
  // What to ask the user before sign-in, for example an API key or a company domain. Pure. Empty when not needed.
  inputs(): readonly InputField[];
  // Check the answers and say how to sign in. Pure. Invalid answers return validation_failed with input keys as paths.
  plan(values: Readonly<Record<string, string>>): Outcome<SetupPlan>;
}
export type SetupPlan =
  | { readonly kind: 'authorization_code'; readonly attributes: Readonly<Record<string, string>> }
  | { readonly kind: 'api_key'; readonly apiKey: string; readonly attributes: Readonly<Record<string, string>> };
```

Core runs the setup loop (architecture 3.5): it puts the plan in the saved setup, creates the state, redirects, calls
`exchange` or `verifyApiKey`, and asks which account when there is more than one. `attributes` is the connector's own
data. It goes from the plan to the auth calls and the saved credentials. The client only ever holds it inside an opaque
saved value. When a customer brings their own OAuth app, its id and secret are setup inputs and travel in `attributes`.

```ts
export interface ConnectorAuth {
  // Build the vendor's authorize URL. Pure; no I/O. Absent when grantTypes has no authorization_code.
  authorizationUrl?(input: {
    redirectUri: string;
    state: string;
    pkceChallenge?: string;
    attributes: Readonly<Record<string, string>>; // from the setup plan
  }): string;

  // Exchange the callback's code for credentials and list the tenants the grant reaches.
  exchange?(
    ctx: AuthContext,
    input: {
      redirectUri: string;
      callbackParams: Readonly<Record<string, string>>;
      pkceVerifier?: string;
      attributes: Readonly<Record<string, string>>; // from the setup plan
    },
  ): Promise<Outcome<{ credentials: Credentials; tenants: readonly TenantSummary[] }>>;

  // Refresh. 'invalid_grant' (or the vendor's equivalent) returns error auth_required, which core treats as final.
  // Returns what the vendor sent. Without a new refresh token in it, core keeps the old one.
  refresh?(ctx: AuthContext, credentials: Credentials): Promise<Outcome<Credentials>>;

  // Check an API key with one cheap vendor call and return the credentials to save. Absent without api_key.
  verifyApiKey?(
    ctx: AuthContext,
    input: {
      apiKey: string;
      attributes: Readonly<Record<string, string>>;
    },
  ): Promise<Outcome<{ credentials: Credentials; tenants: readonly TenantSummary[] }>>;

  // How the credentials go on a request. Pure. Core calls it for every request with auth 'grant'.
  // Most vendors: { headers: { authorization: 'Bearer ...' } }. Some API keys go in a header or a query parameter.
  apply(credentials: Credentials): {
    readonly headers?: Readonly<Record<string, string>>;
    readonly query?: Readonly<Record<string, string>>;
  };

  // Revoke at the vendor where supported. Absent means the vendor has no revoke endpoint.
  revoke?(ctx: AuthContext, credentials: Credentials): Promise<Outcome<void>>;
}
```

- PKCE verifier and challenge are generated by core (S256) when `manifest.pkce` is true.
- Vendor-specific values needed for later calls (instance URL, API domain, data center, organization URL) are kept
  in `credentials.attributes` or `tenant.attributes`. The connector defines and validates their shape with its own
  zod schema; core treats them as an opaque string map.
- `AuthContext` gives the connector `http` (section 6) without grant credentials, the clock, the logger and the signal.
- When the browser comes back with the standard OAuth `error` parameter, core returns `permission_denied` and does not
  call `exchange`.
- A credential placed in a query parameter is removed from every URL core logs or puts in an error.

## 4. Object handlers

```ts
export interface ObjectHandler<R, C, U> {
  list?(ctx: CallContext, query: ListQuery): Promise<Outcome<Page<R>>>;
  get?(ctx: CallContext, id: RemoteId, options: ReadOptions): Promise<Outcome<R>>;
  create?(ctx: CallContext, input: C): Promise<Outcome<R>>;
  update?(ctx: CallContext, id: RemoteId, input: { changes: U; options: UpdateOptions }): Promise<Outcome<R>>;
  delete?(ctx: CallContext, id: RemoteId, options: DeleteOptions): Promise<Outcome<void>>;
  search?(ctx: CallContext, query: SearchQuery): Promise<Outcome<Page<R>>>;
  listDeleted?(ctx: CallContext, query: { since: Instant; cursor?: string }): Promise<Outcome<Page<DeletedRecord>>>;
}
// ReadOptions = Pick<ListQuery, 'fields'>.

export interface LeadHandler extends ObjectHandler<Lead, LeadCreate, LeadUpdate> {
  convert?(ctx: CallContext, id: RemoteId, input: LeadConvert): Promise<Outcome<LeadConvertResult>>;
}

// One entry per ObjectType, typed by the unified read, create and update types of that object.
export type ObjectHandlers = {
  readonly user?: ObjectHandler<User, never, never>;
  readonly company?: ObjectHandler<Company, CompanyCreate, CompanyUpdate>;
  readonly contact?: ObjectHandler<Contact, ContactCreate, ContactUpdate>;
  readonly lead?: LeadHandler;
  readonly deal?: ObjectHandler<Deal, DealCreate, DealUpdate>;
  readonly pipeline?: ObjectHandler<Pipeline, never, never>;
  readonly task?: ObjectHandler<Task, TaskCreate, TaskUpdate>;
  readonly call?: ObjectHandler<Call, CallCreate, CallUpdate>;
  readonly meeting?: ObjectHandler<Meeting, MeetingCreate, MeetingUpdate>;
  readonly note?: ObjectHandler<Note, NoteCreate, NoteUpdate>;
  readonly email?: ObjectHandler<LoggedEmail, LoggedEmailCreate, LoggedEmailUpdate>;
};
// Build this type as a mapped type over a single table of (ObjectType -> schemas) in core, so adding an object is one
// table entry. The table is the same one the `Crm` factory uses. LeadHandler is the one extension.

export interface FieldsHandler {
  // One page of the field definitions of one object in this tenant, standard and custom. Core asks again with the
  // page's nextCursor until a page has none, keeps the whole list, and fails with `internal` on a cursor that comes
  // back again (the same guard as every list). A vendor that gives every field in one answer returns one page.
  list(ctx: FieldsContext, objectType: ObjectType, cursor?: string): Promise<Outcome<Page<FieldDefinition>>>;
  // Tenant settings the mappings need. Read once per connection and cached with the field definitions.
  settings(ctx: FieldsContext): Promise<Outcome<TenantSettings>>;
}
// FieldsContext is CallContext without `fields` (section 5). CallContext extends it, and it extends AuthContext.

export const TenantSettings = z
  .object({
    defaultCurrency: CurrencyCode.optional(),
    multiCurrency: z.boolean().optional(),
    timeZone: z.string().optional(), // IANA name
  })
  .readonly();
```

Rules for handlers:

- Input is already validated by core against the unified write schema and the tenant's field definitions. The
  handler maps it, sends it, maps the response. It does not validate unified input again.
- Vendor responses are parsed with the connector's own zod schemas of the vendor payload (`src/vendor/*.ts`), then
  mapped by pure functions (`src/map/*.ts`). A parse failure returns `response_invalid`, with the zod issues in its
  diagnostic.
- Vendor record schemas accept unknown properties (custom fields arrive as extra properties on several vendors) and
  hand them to the custom field mapper. They never strip them silently.
- Mapping functions are pure, total and tested with fixtures. They never call I/O. They take the field definitions
  and tenant settings as arguments; `ctx.fields` supplies them from core's cache.
- A vendor value that has no unified equivalent is not invented. Either it maps to a documented unified value, it
  goes into `customFields` under its field key, or the handler returns `response_invalid` and the mapping gap
  becomes a spec question.
- Core validates every handler result against the unified read schema and the field definitions before returning it
  to the host.
- `update` with `expectedVersion` when the vendor supports concurrency tokens sends it; when the vendor does not, and
  `optimisticConcurrency` is false, core rejects the call with `unsupported` before calling the handler.
- `search` returns only exact matches by the rules in architecture 5.1. Core's `fields/` exports the normalizers
  (`normalizeEmail`, `phoneDigits`, `normalizeDomain`, `normalizeName`) so every connector filters the same way.

## 5. Call context

```ts
export interface CallContext {
  readonly tenant: TenantSummary;
  readonly credentials: Credentials; // fresh: core refreshed it if needed
  readonly http: HttpClient; // adds grant auth, host check, limiter, retries, timeout
  readonly fields: FieldCache; // definitions(objectType) and settings(), from core's cache
  readonly clock: Clock;
  readonly logger: Logger;
  readonly signal: AbortSignal;
}
```

`FieldCache` calls the connector's `FieldsHandler` on a miss. `FieldsHandler` gets a `FieldsContext`, which has no
`fields`, so loading definitions can never ask the cache for definitions.

## 6. HTTP client and response classification

```ts
export interface HttpRequest {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly url: string; // absolute https URL; its host must match manifest.allowedHosts
  readonly headers?: Readonly<Record<string, string>>;
  readonly query?: Readonly<Record<string, string>>;
  readonly body?:
    | { readonly kind: 'json'; readonly value: JsonValue }
    | { readonly kind: 'form'; readonly value: Readonly<Record<string, string>> }
    | { readonly kind: 'text'; readonly value: string; readonly contentType: string };
  readonly operation: string; // "deal.list", used in logs, metrics and errors
  readonly retrySafe: boolean; // true for reads, and for writes with a vendor-honored idempotency key
  readonly auth: 'grant' | 'none' | { readonly kind: 'basic'; readonly user: string; readonly password: string };
  readonly timeoutMs?: number;
}

export interface HttpResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>; // lower-case names
  readonly bodyText: string;
}

export type Classification =
  | { readonly kind: 'ok'; readonly quota?: QuotaReading }
  | {
      readonly kind: 'retry';
      readonly afterMs?: number;
      readonly reason: ErrorCode;
      readonly quota?: QuotaReading;
      readonly diagnostic?: VendorDiagnostic;
    }
  | { readonly kind: 'error'; readonly error: ClassifiedError; readonly diagnostic?: VendorDiagnostic };

// Remaining quota the vendor reported in this response (architecture 4.3).
export type QuotaReading = {
  readonly rule: 'rate' | 'daily_quota';
  readonly remaining: number;
  readonly limit?: number;
  readonly resetsAt?: Instant;
};

export interface HttpClient {
  // Sends, applies core policy, classifies with `classify`. On 'ok' parses the body as JSON and returns it through
  // the schema. This is the single trust boundary where unknown data becomes typed.
  json<T>(
    request: HttpRequest,
    schema: z.ZodType<T>,
    classify: Classifier,
  ): Promise<Outcome<{ value: T; response: HttpResponse }>>;
  text(request: HttpRequest, classify: Classifier): Promise<Outcome<HttpResponse>>;
}
export type Classifier = (response: HttpResponse) => Classification;
```

- Before every send, core parses `url`, requires `https:`, and checks its host against `manifest.allowedHosts`. A
  miss returns `internal`, and nothing is sent.
- `JsonValue` is the JSON value type of request bodies and connector options, defined in core's `contract/`, and
  `JsonObject` is a `JsonValue` that is an object. A self-referencing type alias for JSON is the one documented
  exception to the no-recursion rule, limited to `JsonValue`'s declaration. Every function over it uses an explicit
  stack.
- Each connector has one `classify.ts` that knows the vendor's error shapes. Status codes alone are not enough for
  several vendors (errors inside 200 responses, several error codes under 400, partial success in batch calls).
  Classification reads the body when needed, with `parseJson(bodyText, schema)` from `@gimble/server/connector` and a schema of
  the vendor's error shape. The vendor notes in `vendors/` say which shapes exist.
- `classify.ts` writes the unified `message` itself and never copies the vendor's text into it. When the vendor names a
  field, `classify` reports it in `issues` under the unified field or field key.
- A classification of `auth_required` on a request with the grant makes core refresh the grant and send the request once
  more. Core does not look at the status code: which response means that the credentials were refused is the vendor's
  language. A permission the user lacks is `permission_denied`, never `auth_required`.
- Core handles: network errors, aborts, timeouts, refresh-and-retry, and retries per the policy.
- Core does not follow redirects. A redirect response goes to `classify` like any other, so credentials never reach a
  host that was not checked.

## 7. Pagination helpers

`nextCursor` is any string that lets the same method of the same adapter continue. Core wraps it before the client sees
it, together with the connector, its version and the operation, and unwraps it on the next call. So the handler gets
back exactly the string it returned, and the page goes to the version that made the cursor. A cursor from another
connector or operation, or from a version the connector no longer has, returns `validation_failed`.

A connector whose position has several parts packs them with `encodeCursor(fields)` and reads them with
`decodeCursor(cursor, schema)`, which returns an `Outcome`. Both are exported by `@gimble/server/connector`.

### Jobs

Some vendors do a write as a job: one call starts it, and another tells its status. A connector waits for the job with
`pollJob(ctx, check)`, exported by `@gimble/server/connector`, and never with a loop or a sleep of its own.

```ts
export function pollJob<T extends object>(
  ctx: Pick<CallContext, 'clock' | 'signal'>,
  check: () => Promise<Outcome<T | undefined>>, // undefined while the job runs
): Promise<Outcome<T>>;
```

- `pollJob` calls `check` at once, and again after each wait, until `check` returns a value or a failure, and returns
  that.
- The waits are the delays of the retry policy (architecture 4.2) without jitter: 500 ms, doubling, at most 30 s.
- When the next wait would end more than 2 minutes after the first call, it returns `timeout`, retryable, whose
  message says the change may have been made.
- When the handle closes during a wait, it returns `aborted`.

## 8. Connector checks

The contract suite (section 9) fails a connector when any of these is true. They are faults in a connector's code, so
they are found when it is tested and not looked for again on every `connect`:

- the manifest fails its schema;
- `versions` is empty, or `defaultVersion` is not one of its keys;
- an object has handlers but no entry in its version's `features`, or the reverse;
- an object's `fields` features leave out a field of its unified schema or name one that does not exist;
- an object has a `delete` handler but no `deletion`, or the reverse;
- `searchFields` is non-empty without a `search` handler, or the reverse;
- `grantTypes` has `authorization_code` without `authorizationUrl`, `exchange` and `refresh`, or `api_key` without
  `verifyApiKey`;
- a limit rule's `credentialKinds` names a kind that no grant type gives (`api_key` gives `api_key` credentials,
  every other grant type `oauth`);
- an `allowedHosts` entry is not a host name or a `*.` suffix;
- `optimisticConcurrency` is true for an object with no `update`.

## 9. Testkit contract suite

`@gimble/server/testkit` exports `runConnectorContract({ connector, options, fixtures })`. A connector's test file calls it
once. It makes the checks of section 8, then runs for every version of the connector and, for each declared operation,
against the mock fetch:

1. A success response from fixtures maps to a value that passes the unified read schema and the fixture's field
   definitions.
2. Every error fixture classifies to its expected error code and retryability.
3. A list with two pages walks both pages and stops; a repeated cursor ends with `internal`.
4. A write sends a request whose body matches the recorded expected request fixture.
5. A refused access token on an OAuth grant triggers exactly one refresh and one retry.
6. A rate-limit response with a delay is retried after exactly that delay on the fake clock (no real waiting).
7. A record fixture with one custom field of every type the vendor has maps each to the right `CustomFieldValue`,
   and a write of each type sends the vendor's format back.
8. A request to a host outside `allowedHosts` is refused and the mock fetch is never called.
9. The generic client passes. It is one program in the testkit, written only against the setup steps and `Crm`. It is
   handed a target and never looks inside it. It sets up a connection through the setup loop, reads `capabilities()`,
   uses every operation and field listed, and checks that everything not listed returns `unsupported` without a
   request. It is the same code for every connector and version, and takes no connector-specific argument. The
   fixtures must give it something to use: the check fails, naming the version and object, for each listed operation
   no call fixture uses, each field listed as readable that no record returned by a successful call fixture holds, and
   each field listed as writable (not `never`) that no successful create or update fixture puts in its input.
10. Nothing of the vendor reaches the client: for every fixture, no returned error contains the vendor's name, code or
    message from that fixture.
11. Versions agree: the same record, given as a fixture in each version's format, has the same id and field keys.
12. Changes (section 11): every received request of the changes fixture gives exactly its changes. With another secret
    (proof `watch`), or without its headers or with a changed body (proof `app`), it returns `permission_denied`. For
    proof `watch`, a body that cannot be read returns `response_invalid`, and starting and stopping a watch sends
    exactly the requests of the fixture. The fixture shows a change of every object that `supports` lists, and no
    other kind.

`runConnectorContract` returns a promise of a report. It does not call a test framework itself, so the testkit depends
on none. A connector's test asserts that the report has no failures, in whatever framework it uses. The testkit also
exports `contractChecks`, the name of every check in the order of the report, so the test can be one test per check that
share one run of the suite: each test then names its check when it fails, and the process's one-time warm-up is not
charged to a single test. Each entry:

```ts
{ check: CheckName; version?: string; objectType?: ObjectType } & ({ passed: true } | { passed: false; message: string })
```

- A check with no fault gives one passing entry. A check with faults gives one failing entry per fault, with the version
  and object of the fault when it has them.
- The check names are those of section 8 (`manifest`, `versions`, `features`, `fields`, `deletion`, `search`, `grants`,
  `limits`, `concurrency`), then `fixtures`, then one name for each numbered check above: 1 `read`, 2 `errors`, 3 `pages`,
  4 `request`, 5 `refresh`, 6 `rate_limit`, 7 `custom_fields`, 8 `hosts`, 9 `client`, 10 `vendor_leak`,
  11 `agreement`, 12 `changes`.
- `fixtures` fails for a fixture version the connector does not have, for fixtures of an object that has no handlers in
  that version, and for a call fixture whose operation has no handler.

How the suite runs a call fixture, the way an application would:

- Each call fixture runs on a new connection, opened through `startSetup` and `continueSetup` with the version's setup
  fixture and then `connect`, and the call goes through the `Crm` the application would get. So core's checks of
  input and output are part of every check.
- The clock is a replay clock. Its time moves only when nothing else can run and no request is open: then the earliest
  `sleep` ends and the time moves to its end. So core's retries never wait, and a timeout never ends a request that a
  fixture is still answering.
- The suite wraps the connector's `exchange`, `verifyApiKey` and `refresh`, its field handlers, the version's
  `narrow` and its pipeline `list`, so each request they send is answered from their fixture: `<version>/setup.json`,
  `<version>/fields/<object>.json`, `<version>/settings.json`, `<version>/capabilities.json` or
  `<version>/pipeline/list.json`. Core reads pipelines before a deal write that names a pipeline or a stage, so the
  pipeline list fixture answers that read and the deal fixture holds only the deal's own requests. Every other request
  is answered from the call fixture being run. After the last response of a fixture, its last response is sent again, so
  core's retries of a retryable error get the same answer.
- A request that no fixture answers fails the check that ran it, with a message that names the missing file.
- The setup loop answers a redirect step with the fixture's `callbackParams` and the step's `state`, a form step with
  an `account` field with the fixture's `account` (the first choice otherwise), and any other form step with `inputs`.
- Check 1 passes when the call returns `ok`, and each fields fixture gives exactly its `definitions` through
  `crm.fields.list`. Each settings fixture runs the version's first call fixture with its handler replaced by one that
  reads the settings through the context core gave it and then stops the call; it passes when they are exactly the
  fixture's `settings`. A capabilities fixture passes when `crm.capabilities()` gives exactly its `capabilities`.
  Check 2 passes when the call returns its fixture's `code` and `retryable`.
- A call fixture whose `input` does not fit its operation fails the check that ran it.
- Check 11 compares the record each case returns with the record of the same case in the first version that has it:
  the id, and the field keys, with each custom field counted as `customFields.<key>`.
- Check 7 compares, for each call fixture whose `expect` gives `customFields`, the custom fields of the record the call
  returns; a call that returns no record fails. For each object with a fields fixture, it also fails when no call
  fixture returns a custom field of each type its custom definitions have (`unsupported` aside), and when no `create` or
  `update` fixture with a `request` writes a custom field of each of those types that is not read-only. Check 4 then
  checks the vendor format that write sends.
- Check 8 runs the version's first call fixture with its handler replaced by one that sends to `outside.invalid`
  through the context core gave it. It passes when the call returns `internal` and nothing was sent.
- Check 9 opens one more connection through the setup loop, with the version's setup, fields, settings and capabilities
  fixtures, and reads `capabilities()`, narrowed when the version narrows. It fails when that read fails, and when an
  operation the capabilities list on an object has no call fixture of that object and operation. It then calls every
  other operation the object has through `Crm`, one at a time, with fixed inputs that fit the operation and name no
  vendor. Each call must return `unsupported` and send no request.
- Check 10 looks at each error a call fixture returns. It fails when the error's `message`, or the `message` of one of
  its issues, contains the connector's `displayName` or any string of 8 or more characters from the bodies of the
  fixture's responses.

Fixture layout per connector: `test/fixtures/<version>/<object>/<case>.json` for one call,
`test/fixtures/<version>/fields/<object>.json` for the object's field definitions,
`test/fixtures/<version>/settings.json` for the tenant settings, `test/fixtures/<version>/capabilities.json` for what
`narrow` reads, `test/fixtures/<version>/setup.json` for the sign-in, and `test/fixtures/<version>/changes.json` for
the changes. Every fixture names its source.
Sandbox fixtures are scrubbed (see AGENTS.md). One call's fixture:

```ts
{
  source: string;                  // the vendor doc URL, or "sandbox YYYY-MM-DD"
  operation: Operation;            // unified-model.md section 8
  input?: JsonObject;              // what the call is given; see below
  request?: {                      // the request the handler must send (check 4)
    method: string; url: string; query?: Record<string, string>; body?: JsonValue;
  };
  responses: readonly { status: number; headers?: Record<string, string>; body: JsonValue | string }[];
  expect:
    | { ok: true; customFields?: CustomFields }             // check 7 compares customFields when given
    | { ok: false; code: ErrorCode; retryable: boolean };   // check 2
}
```

- `input` by operation: the query for `list` and `search`; the unified create value for `create`;
  `{ id, options? }` for `get` and `delete`; `{ id, changes, options? }` for `update`; `{ since, cursor? }` for
  `list_deleted`; `{ id, input }` for `convert`. `options` are those the `Crm` method takes.
- `responses` are sent in order, one per request: one entry for most cases, two for the two-page list of check 3.
- A fields file has `source`, `request?` and `responses` as above, and `definitions`: the `FieldDefinition` list the
  connector must return for those responses. A settings file has the same three, and `settings`: the expected
  `TenantSettings`. A capabilities file has the same three, and `capabilities`: the `Capabilities` that
  `crm.capabilities()` must give after `narrow` reads those responses; a version that narrows with requests needs one. A
  setup file has `source` and `responses` as above, the answers to the setup form as `inputs?`, the parameters the
  browser brings back from the vendor's sign-in page (without `state`) as `callbackParams?`, and the tenant id to choose
  when the grant reaches several as `account?` (the first one otherwise). A changes file has `source`, `received`, and for
  proof `watch` also `watch`: the `secret`, the `objectTypes`, and the `responses` and `requests` of starting and
  stopping it, both empty for a connector that sends nothing and gives `steps`. `received` holds each request of the CRM with the time it arrives `at` and the `changes` it gives.
- The same `<case>` name under two versions is the same record in each version's format (check 11).
- `loadFixtures(directory)` reads the tree into one value, `{ [version]: { calls, fields, settings?, capabilities?,
setup?, changes? } }`, and checks each file with a zod schema. A file outside the layout, a file that is not JSON, and a file
  that fails its schema are faults; if there is any, it throws a `UsageError` that lists every fault with its file and
  the place in the file. `runConnectorContract` takes that value and never reads files itself.

## 10. Live suite and test data generator

`@gimble/server/testkit` also exports `runLiveSuite({ crm, seed, profile?, clock?, log?, record? })`, `recordingFetch`,
`scrubOf`, `runLive` and `generate`. A connector's `test/live/` file opens a `Crm` on a sandbox connection and calls
`runLiveSuite` once, which `runLive` does for it; see Running against a sandbox below. The live suite is the generic
client of section 9 check 9, run against the real CRM instead of the mock fetch, with values from the generator. It
takes no connector-specific argument.

- `profile` is the generator profile, `plain` when absent.
- `clock` paces the waits for eventual search and `listDeleted`; the system clock when absent. Unit tests of the suite
  pass a mock clock.
- `record` saves each call as a call fixture; see Recording below.
- `log` receives one line with the seed and run tag at the start, and one line per problem; `console.log` when absent.
- It resolves to `{ passed, seed, tag, problems }`. Each problem names the object type, the step (`start`, `create`,
  `update`, `search`, `list`, `delete`, `list_deleted`, `unsupported` or `cleanup`) and a message. Expected failures
  of the CRM are problems, never throws.

The generator:

- Makes values for every unified object the connection lists in `capabilities()`, for every field listed there, and
  for every custom field in the connection's field definitions. It never makes a value for a field the connection
  does not list, and never writes a read-only field.
- Is deterministic: a seeded generator inside the testkit, no `Math.random`. The same seed gives the same values. The
  seed is printed at the start of the run and in every failure, so a failure can be run again exactly.
- Makes readable values from built-in word lists (ASCII source, invented and common words): first and last names,
  company names, deal titles, task subjects, sentences for notes. No dependency for this.
- Keeps every value fictional: email addresses at `example.com`, `example.org` and `example.net` (reserved by
  RFC 2606), with the time of the run in it, because a CRM may refuse an address it already has, phone numbers in the range 555-0100 to 555-0199, web sites under `example.com`, invented
  street names.
- Makes values per field type: text and textarea of several lengths up to the definition's `maxLength` (255 when it
  has none); number, percent and money as decimal strings with at most the definition's `decimals` (2 when it has
  none); dates and date-times inside one year around the run; `enum` and `multi_enum`
  only from the field's options; `reference` and `user` only to records the run created or users the connection
  lists; boolean both ways.
- Makes values for unified fields from one table of value makers in the testkit, typed as a mapped type over core's
  object schemas, so the compiler fails when a unified field has no maker. The schemas stay the one source of each
  field's shape; the table only chooses sample values.
- Has two profiles. `plain` makes typical values. `hard` adds names with apostrophes and quotes (O'Brien), letters
  outside ASCII written in source as `\u` escapes, the largest and smallest numbers the field's decimals allow, and
  clearing every optional field on update.
- Writes what any connection can take: a pipeline and its stage together, the start and the end of a meeting together,
  links only to the types that `maxLinks` allows, a field the schema requires and the connection cannot write at its
  empty value, `done` or `taskStatus` of a task but never both, because only the CRM knows which statuses are done, a
  lost reason only with a lost stage, and a call of at most a day.

What the live suite does, for each listed object and operation, in order:

1. Create a record with every writable listed field, then `get` it and compare field by field: text exactly, decimals
   by value, enums by option key, dates by date. The kind of an email address, a phone number or an address may come
   back as `other`, for a CRM that does not keep it. A deal written to a won or lost stage is compared by its `outcome`,
   because a CRM may keep the real stage beside it, and not by its close date, which is then the day it was closed. Links
   nobody wrote are ignored: a CRM may add the contact and company of a linked deal. The record that the create returned is compared in the same way.
2. Update a part of the fields, and compare the record it returned and what `get` gives.
3. Find it by `search` on each listed search field. Where `searchConsistency` is `eventual`, it asks again until the
   record appears or a deadline passes; it waits for the record, not for a fixed time.
4. Find it by `list`, walking pages.
5. After steps 1 to 4 ran for every object, delete the records, newest first, so a record is deleted before the records
   it points at. After each delete, check that `get` returns `not_found`, and, where listed, that `listDeleted` returns
   it, asking again until a deadline passes.
6. Call one operation the connection does not list, and check it returns `unsupported`. That no request was sent is
   checked by section 9 check 9 against the mock fetch; a live run cannot see the requests.

Safety of the sandbox:

- Every record the suite creates carries a run tag, `gimble-live-<seed>-<start time>`, in its name or subject. The
  suite only updates and deletes records it created in this run, by the ids it got back. It never changes a record it
  did not create.
- At the end it deletes every record it created, also after a failure or a throw. A record it cannot delete because
  `delete` is not listed is reported as a `cleanup` problem with its id.
- At the start, for each object that lists `list` and `delete`, it walks the first 20 pages of `list` and deletes the
  records whose run tag is older than one day, which a crashed run left behind. It uses `list`, not `search`, because
  a search by a tag fragment is not a search field every CRM offers.

Recording: a live run can save each call it makes as a call fixture for section 9. The values are fictional by
construction; ids that identify the tenant are still scrubbed. The library writes no files, so the caller wires it:

- `recordingFetch(fetch)` wraps the fetch the caller passes to `connect`, and returns `{ fetch, take }`. `take()` gives
  the exchanges sent since the last `take`, oldest first, and forgets them. An exchange is the request (method, the URL
  without its query, the query, the body) and the response (status, headers without `set-cookie`, body). A body that
  parses as JSON is kept as JSON and any other as text; an empty request body is left out. An exchange whose bodies or
  query name an `access_token`, a `refresh_token` or a `client_secret` is never kept.
- `runLiveSuite` takes `record: { take, save, scrub }`. Before each call it makes through an object of the `Crm`
  (`users`, who are real people, `fields`, `capabilities` and `limits` are not recorded), it calls `take` and drops what
  it gives; after the call it calls `take` again. When the call sent a request, it builds one call fixture: `source` is
  `sandbox <date of the run>`, `operation` and `input` are the call's in the form of section 9, `request` is the first
  exchange's, `responses` are every exchange's in order, and `expect` is how the call ended, without `customFields`.
- `scrub(text)` gets the fixture as JSON text and returns it with the ids that identify the tenant replaced. The caller
  writes it, because only the caller knows which ids those are. The suite hands the result to `save(file, fixture)`,
  with `file` `<object>/live-<n>-<operation>.json` and `n` the number of the call in the run, three digits. The caller
  writes it under the version's folder.
- A fixture that does not fit the schema of section 9 after `scrub` is not saved, and the log gets one line that names
  its file.
- The suite makes one call at a time, so the exchanges of a call are its own. It reads `capabilities()` before its
  first call, which loads the field definitions of every listed object into core's cache; the caller connects with a
  `fieldCacheTtlMs` longer than the run, so no call reads them again. A request core sends inside a call for something other than the handler (the
  tenant settings, pipelines before a deal write, a token refresh) is recorded with the call, and section 9 answers it
  from another file, so that fixture does not replay. The caller runs `runConnectorContract` on the saved fixtures
  before keeping them, which names each one that does not.

Running against a sandbox: `runLive({ connector, options, inputs, signIn?, receiver?, seed, fixtures?, fetch?, clock?, log? })` is what a
connector's `test/live/` file calls.

- It runs the connector's setup with `inputs` as the answers to its form. It resolves to `{ ok: false, message }` when
  the setup fails.
- A connector that signs in at the CRM's own page passes `signIn: await browserSignIn({ port, log? })`. It listens on
  `http://localhost:<port>/callback`, logs the address a person opens, and gives core what the browser
  brings back. It never logs that, because it holds the sign-in code.
- It connects with a `fieldCacheTtlMs` of one day and calls `runLiveSuite` once.
- With `fixtures`, the connector's fixture directory, it records the run: `save` writes each fixture to
  `<fixtures>/<version of the connection>/<file>`, and `scrub` replaces the name of the account in its own address
  (`scrubHosts` of the manifest's `allowedHosts`), every email address outside `example.com`, `.net` and `.org`
  (`scrubEmails`), and then every input value, the tenant id and the tenant's name (`scrubOf`). A person reads the saved
  files before they are committed. The connector's contract test then replays them in `npm test`, which names each one
  that does not.
- With `receiver: await webhookReceiver({ address, port, log? })` it also checks the changes of section 11. The receiver
  listens on `http://localhost:<port>`, which the operator's public `address` forwards to. Before the suite, `runLive`
  starts a watch on every object the connection reports changes of. When the watch has steps for a person, the receiver
  logs them, with the secret of the watch, and waits until that person opens `/done` on it. Each request goes through
  `receiveChanges` as it arrives. After the suite, every record it created, updated or deleted must have been reported
  within five minutes, as far as the connection lists that kind of change. A change that did not come and a request that
  could not be read are problems of the step `changes`. Then it stops the watch and closes the receiver.
- It resolves to `{ ok: true, live }`, with the live suite's report.
- `scrubOf(secrets)` replaces each secret where it stands alone, not inside a longer word or number: the n-th by
  `secret-<n>`, or by a number of the same length when it is all digits, so the JSON still parses.
- The `test/live/` file reads the token from an environment variable named in the connector's README, and fails at once
  without sending a request when it is not set. `npm run test:live -w @gimble/<connector>` runs it; `npm test` and CI
  never do.

## 11. Changes

```ts
type ChangesHandler = AppChanges | WatchChanges;

interface AppChanges {
  readonly proof: 'app'; // the CRM signs with a secret of the operator's app, which `configure` closes over
  readonly supports: ChangeKinds; // the kinds of change, by object
  read(request: IncomingRequest, input: { now: number }): Outcome<readonly VendorChange[]>;
}
interface WatchChanges {
  readonly proof: 'watch'; // the CRM proves each request with the secret of one watch
  readonly supports: ChangeKinds;
  start(ctx: CallContext, input: { address; secret; objectTypes }): Promise<Outcome<{ endsAt?; steps?; attributes }>>;
  stop(ctx: CallContext, input: { attributes }): Promise<Outcome<void>>;
  read(request: IncomingRequest, input: { now: number; secret: string }): Outcome<readonly VendorChange[]>;
}
```

- The handler belongs to the connector and not to a version, because a request arrives before a connection is known. Core
  leaves out the objects the connection's version does not have.
- `read` is pure: it sends nothing and never throws. It checks the proof first, with `sameSecret`, which compares in
  constant time. `IncomingRequest` has header names in lower case and the body as text.
- A connector whose proof is `app` always gives the `tenantId` of a change, equal to the one of its sign-in. One whose
  proof is `watch` gives it when the request names an account, and core compares it.
- `start` returns `steps` when only a person can set the changes up at the CRM, and then sends nothing.
- `start` leaves nothing behind when it fails. `stop` returns `not_found` for a watch that is gone, which core counts as
  stopped.
- An event about something that has no unified object gives no change. It is not an error.
