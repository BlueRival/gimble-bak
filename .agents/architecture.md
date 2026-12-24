# Architecture

## 1. Packages

npm workspaces in one repo. Each package is versioned and published on its own.

| Package                | Folder                  | Contents                                                                                                                                                                                           |
| ---------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@gimble/server`       | `packages/server`       | Unified model (schemas and types), runtime (setup, connections, auth coordination, HTTP, limits, retries, pagination), field metadata and custom field conversion. Runtime dependency: `zod` only. |
| `gimble`               | `packages/gimble`       | No code. Passes on everything `@gimble/server` exports, at the same version.                                                                                                                       |
| `@gimble/salesforce`   | `packages/salesforce`   | Connector for Salesforce Sales Cloud (REST API).                                                                                                                                                   |
| `@gimble/hubspot`      | `packages/hubspot`      | Connector for HubSpot CRM.                                                                                                                                                                         |
| `@gimble/dynamics-365` | `packages/dynamics-365` | Connector for Microsoft Dynamics 365 Sales (Dataverse Web API).                                                                                                                                    |
| `@gimble/pipedrive`    | `packages/pipedrive`    | Connector for Pipedrive.                                                                                                                                                                           |
| `@gimble/zoho-crm`     | `packages/zoho-crm`     | Connector for Zoho CRM.                                                                                                                                                                            |
| `@gimble/freshsales`   | `packages/freshsales`   | Connector for Freshsales (Freshworks CRM).                                                                                                                                                         |

Connectors depend on `@gimble/server` as a peer dependency, so a host has one copy of core and of zod.

Every package with code is published in the `@gimble` npm scope, which the npm organization `gimble` owns. The unscoped
name `gimble` points to `@gimble/server`: both are released together, and `gimble` depends on that same version. So an
application that installs both, or a connector beside `gimble`, has one copy of core. `npm run check:packed` checks it.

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
4. `runtime/`: HTTP client, retry policy, limiter, clock, ids, logger, sealing and opening saved values, grant
   refresh coordination, the setup loop, the `Crm` factory, pagination, field definition cache.
5. `index.ts`: the public API. The functions of section 3.1 and the exported types and schemas. `connector.ts` is the
   public API for the author of a connector.
6. `testkit/` and `testkit.ts`: mock fetch, fake clock, fixture loader, contract suite and live suite, published as
   `@gimble/server/testkit` so that anyone can build and check a connector. It imports only `index.ts` and `connector.ts`, as a
   connector's own test would, and nothing else in core imports it. Lint checks both.

## 3. Runtime objects

The rule everything in this section serves: for any correctly written client of the unified interface, the connector
behind a connection can be swapped and the client still works 100% with whatever the new one supports, with no
change to its code.

The library is code only. It has no data of its own:

- Nothing is kept at module level, and importing a package does nothing. There is no library object to create first.
  State lives in memory in a `Crm`, or in an object the application created and passed in, such as a limiter.
- The library never reads or writes a database, file or environment variable. Only the optional layer of section 10 has
  an interface for a database, which the application implements or takes from a package. The
  application passes in everything a handle needs, and receives everything worth keeping as a return value or through
  the `update` function it passed in.
- The library has no ids for the application's customers or connections and no list of either. Which customer may use
  which connection is the application's own data and its own check.

There are two audiences, with separate interfaces:

- The operator's part of the application chooses the connector and its options, and uses `inspect`, `change`, the
  limiter, the logger and the hooks. Only here may a vendor, a connector option or an API version be named.
- The client is all other application code. It sees setup steps, saved values it treats as opaque, and the `Crm`.
  Nothing there names or reveals the vendor, except the labels people read.

### 3.1 Functions

`@gimble/server` exports plain functions by name. A function is named for what it does, never for the library. A consumer
imports the package as a namespace, or renames the import.

```ts
import * as gimble from '@gimble/server';
import { hubspot } from '@gimble/hubspot';
import { salesforce } from '@gimble/salesforce';

// The application's own table. The library never sees the keys.
const targets: Readonly<Record<string, gimble.Target>> = {
  hubspot: { connector: hubspot, options: { clientId, clientSecret } },
  salesforce: { connector: salesforce, options: { clientId, clientSecret } },
  'salesforce-sandbox': { connector: salesforce, options: { clientId, clientSecret, loginHost } },
};

const opened = await gimble.connect({ ...target, connection: saved, update });
```

```ts
interface Target {
  readonly connector: Connector; // connector-contract.md section 1
  readonly options: JsonObject; // plain data; the connector checks it
}
interface Runtime {
  // every part is optional
  readonly fetch?: typeof globalThis.fetch; // defaults to globalThis.fetch
  readonly clock?: Clock; // defaults to the system clock
  readonly logger?: Logger; // defaults to no output
  readonly hooks?: Hooks; // onRequest, onDiagnostic (section 8)
}
interface ConnectInput extends Target, Runtime {
  readonly connection: string; // a SavedConnection
  readonly update: UpdateConnection; // section 3.3
  readonly connectionId?: string; // the application's own id; only repeated in errors and logs
  readonly limiter?: Limiter; // defaults to one of its own (section 4.3)
  readonly fieldCacheTtlMs?: number; // default 600000 (section 6.1)
}

interface Functions {
  // each member is a named export of `@gimble/server`
  startSetup(i: Target & Runtime & { returnUrl: string; connection?: string }): Promise<Result<SetupStep>>;
  continueSetup(
    i: Target &
      Runtime & {
        setup: string;
        input: Readonly<Record<string, string>>;
      },
  ): Promise<Result<SetupStep>>;
  connect(i: ConnectInput): Promise<Result<Crm>>;
  renew(i: ConnectInput): Promise<Result<void>>;
  revoke(i: Target & Runtime & { connection: string }): Promise<Result<void>>;
  inspect(i: Target & { connection: string }): Result<ConnectionSummary>;
  change(
    i: Target & {
      connection: string;
      version?: string;
      limits?: readonly LimitRule[];
    },
  ): Result<SavedConnection>;
  createLimiter(i?: { clock?: Clock }): Limiter;
}
```

- A target is a connector with its options. The application keeps its targets wherever it likes, including options that
  differ per customer and come from its database. It keeps the name of the target next to each saved connection.
- The connector checks `options` with zod. Invalid options throw `UsageError`, because they are a mistake in the
  application's configuration.
- App credentials (client id, client secret, keys) are in `options`. They stay in memory, are never put in a saved value
  and never logged.

### 3.2 Saved connection

A saved connection is one value that holds all it takes to reach one CRM account, apart from the target: the connector
version, the account (tenant) and the grant. The application receives it when setup is ready, keeps it wherever it
likes, and passes it to `connect`.

- It is a string, `SavedConnection`: base64url of the JSON of `ConnectionData` (`unified-model.md` section 10.2). Client
  code treats it as opaque. Only `inspect` shows what is in it.
- It is encoded, not encrypted, and holds credentials. The docs tell applications to encrypt it at rest and never send
  it to a browser.
- A grant is the credentials of one authorization: an OAuth token set (access token, refresh token, expiry times) or an
  API key. Each connection has its own grant; API key grants never refresh. `authorizationId` is a random id given to
  the grant when the user signs in, and `revision` goes up by one at each refresh.
- Core checks a saved value against its schema each time it opens one. A value that does not parse returns
  `validation_failed`; so does a value made by another connector, or by a version the connector no longer has.
- The format carries a number. A release that changes the format still opens the formats before it.

### 3.3 Connecting

```ts
// Runs `work` on the newest saved value, saves what it returns, and returns that. One at a time per connection.
type UpdateConnection = (work: (current: string) => Promise<string>) => Promise<string>;
```

- `connect` is the factory. It opens the saved value, assembles the connector, its options and the version, and returns
  a `Crm` (section 3.6). It sends nothing.
- `update` is required for every connection, because the client cannot know whether the target changes its credentials.
- `revoke` ends the grant at the vendor. It returns `unsupported` when the vendor has no way to do that. Deleting the
  saved value is the application's part.
- `crm.close()` ends one handle: calls in flight return `aborted`, and credentials, cached field definitions and its own
  limiter are dropped. A refresh already sent is finished and saved first, because stopping it could lose the only
  valid token. Every later call returns `aborted`.
- The library keeps no list of open handles. The application closes the ones it opened.

### 3.4 Token refresh

Some vendors rotate refresh tokens: the old one dies when a new one is issued (which ones is recorded in
`connectors.md`). Two processes refreshing one connection at the same time, or a new token that is not saved, can lose
the connection for good. Only the application can stop two processes, because only it owns the saved value. `update` is
where it does: it reads the newest value, calls `work`, and saves the result, with no second `update` of the same
connection in between.

```ts
// Example over a SQL database: the row lock makes it one at a time across every process.
const update: UpdateConnection = (work) =>
  db.transaction(async (tx) => {
    const row = await tx.one('select saved from crm_connections where id = $1 for update', [id]);
    const next = await work(row.saved);
    await tx.none('update crm_connections set saved = $2 where id = $1', [id, next]);
    return next;
  });
```

Core uses it the same way for every OAuth grant, rotating or not, so a connector's rotation behavior never changes
core's code path. Per call that needs an access token:

1. If the access token in memory is saved and valid for more than the skew (default 120 s), use it.
2. At most one refresh per `Crm` runs at a time; other callers wait for the same promise.
3. Call `update`. Inside `work`, open `current` and compare it with the grant in memory:
   - another `authorizationId`: the user signed in again, so `current` wins;
   - the same `authorizationId`: the higher `revision` wins.
4. If the winner's access token is valid and is not the one the vendor just refused, return it without a vendor call.
   Another process already refreshed.
5. Otherwise call the connector's `refresh` and return the new credentials with `revision` plus one. Everything else in
   `current` (version, limits) is kept as it is.
6. Use the new access token only after `update` resolves, so a token is never in use before it is saved.

When something fails:

- `work` never throws for a failed refresh. It returns the winner unchanged and core reports the failure from the call.
- The vendor says the grant is invalid: the call returns `auth_required`, and so does every later call on this `Crm`,
  without a vendor call. The application shows its user a sign-in through `startSetup` with the saved connection, and
  connects again with the new value.
- The vendor refuses an API key: the same, at once. An API key is never refreshed.
- A transient failure returns a retryable error.
- The connector's `refresh` throws: the call returns `internal`, and the saved value stays as it is.
- `update` throws after the vendor issued a new token: the call returns `unavailable`, retryable. The `Crm` keeps the
  new credentials, and the next call saves them through step 3 before it sends anything. If the process ends before
  that, the user has to sign in again.
- `update` may run `work` more than once (a transaction that is retried). Step 3 makes the second run return the
  credentials the first one got.
- `update` never runs `work`: the call returns `unavailable`.
- `current` cannot be read, or belongs to another account: the call returns `validation_failed` and the saved value
  stays as it is.

A refresh answer without a new refresh token keeps the old one (RFC 6749 section 6). An access token without an expiry
time is refreshed only after the vendor refuses it.

Some CRMs end a sign-in that is not used for weeks. `renew` refreshes the access token when it has ended, the same way,
and reads no record. An application calls it now and then for connections nobody uses.

The refresh HTTP timeout is 20 s by default, so a lock held by `update` lasts no longer than that plus one save.

### 3.5 Setup (client view)

`SetupStep` and `InputField` are in `unified-model.md` section 10. Connections are made at run time, as data. Every
target is set up through the same loop:

1. `startSetup` returns the first step.
2. `form`: the host shows the listed inputs and passes the answers to `continueSetup` as `input`.
3. `redirect`: the host sends the user's browser to `url`. When the browser comes back to `returnUrl`, the host passes
   the query parameters to `continueSetup` as `input`.
4. Steps repeat until `ready`, which carries the saved connection for the host to keep.

Between steps the library remembers nothing. A `form` or `redirect` step carries `setup`, a string (`SavedSetup`) the
host keeps on its server, tied to the signed-in user, and passes back with the next call. It also carries `setupId`. On
return from a redirect, the `state` query parameter is that id, so the host can find the right `setup` when a user has
several open.

Core owns the loop; the connector only states its inputs and interprets the answers (`connector-contract.md`
section 3):

- When the connector has inputs, the first step is a form. Invalid answers return `validation_failed` with the input key
  in each issue's path, and the same `setup` stays usable. Core checks that required answers are there and that the
  answer to a `choice` is one of its options; the connector checks the rest in `plan`. An empty answer counts as absent,
  and an answer the form did not ask for is dropped.
- The setup id is a random value of at least 128 bits and is the OAuth state. After a redirect, `continueSetup` refuses
  an `input` whose `state` is not the id inside `setup`, with `validation_failed`, before any vendor call.
- A setup expires 30 minutes after `startSetup`. An expired one returns `not_found`.
- `setup` holds the PKCE verifier and may hold secrets the user typed. It is encoded, not encrypted: the docs tell hosts
  never to send it to a browser, and to delete it when the next step or `ready` replaces it.
- When one authorization reaches several accounts, the next step is a form with one `choice` input, `account`, listing
  them. One setup makes one connection.
- `startSetup` with `connection` runs the same loop for a connection that needs a new sign-in, and keeps its version
  and limits. `ready` then carries the value that replaces the old one. If the user signs in to a different account, it
  returns `validation_failed`, and the old value is untouched.
- The list of targets a user picks from is the application's own, with its own labels. `connector.manifest.displayName`
  is a default label.

### 3.6 The `Crm` object (client view)

`connect` returns a `Crm`. The type is the same for every connection, and nothing on it tells which connector is behind
it.

```ts
const opened = await gimble.connect({ ...target, connection: saved, update });
if (!opened.ok) return opened;
const crm = opened.value;
const page = await crm.contacts.list({ modifiedSince, pageSize: 100 });
for await (const deal of crm.deals.all({ modifiedSince })) {
  if (!deal.ok) return deal; /* ... */
}
const found = await crm.contacts.search({ field: 'email', value: 'pat@example.com' });
const created = await crm.deals.create({ name, amount: { amount: '5000', currency: 'USD' }, customFields });
const fields = await crm.fields.list('deal'); // standard and custom field definitions
const caps = await crm.capabilities();
await crm.close();
```

```ts
// What a caller may pass: plain strings and objects. Core validates them at run time.
type In<S extends z.ZodType> = z.input<S>;

interface ObjectApi<R, C, U> {
  list(query?: In<typeof ListQuery>): Promise<Result<Page<R>>>;
  all(query?: Omit<In<typeof ListQuery>, 'cursor'>): AsyncIterable<Result<R>>; // ends after the first error
  get(id: string, options?: Pick<In<typeof ListQuery>, 'fields'>): Promise<Result<R>>;
  create(input: C): Promise<Result<R>>;
  update(id: string, changes: U, options?: In<typeof UpdateOptions>): Promise<Result<R>>;
  delete(id: string, options?: In<typeof DeleteOptions>): Promise<Result<void>>;
  search(query: In<typeof SearchQuery>): Promise<Result<Page<R>>>;
  listDeleted(query: { since: string; cursor?: string }): Promise<Result<Page<DeletedRecord>>>;
}
interface LeadApi extends ObjectApi<Lead, In<typeof LeadCreate>, In<typeof LeadUpdate>> {
  convert(id: string, input: In<typeof LeadConvert>): Promise<Result<LeadConvertResult>>;
}

interface Crm {
  readonly users: ObjectApi<User, never, never>;
  readonly companies: ObjectApi<Company, In<typeof CompanyCreate>, In<typeof CompanyUpdate>>;
  readonly contacts: ObjectApi<Contact, In<typeof ContactCreate>, In<typeof ContactUpdate>>;
  readonly leads: LeadApi; // ObjectApi plus convert
  readonly deals: ObjectApi<Deal, In<typeof DealCreate>, In<typeof DealUpdate>>;
  readonly pipelines: ObjectApi<Pipeline, never, never>;
  readonly tasks: ObjectApi<Task, In<typeof TaskCreate>, In<typeof TaskUpdate>>;
  readonly calls: ObjectApi<Call, In<typeof CallCreate>, In<typeof CallUpdate>>;
  readonly meetings: ObjectApi<Meeting, In<typeof MeetingCreate>, In<typeof MeetingUpdate>>;
  readonly notes: ObjectApi<Note, In<typeof NoteCreate>, In<typeof NoteUpdate>>;
  readonly emails: ObjectApi<LoggedEmail, In<typeof LoggedEmailCreate>, In<typeof LoggedEmailUpdate>>;
  readonly fields: {
    list(objectType: ObjectType): Promise<Result<readonly FieldDefinition[]>>;
    refresh(objectType: ObjectType): void;
  };
  readonly changes: ChangesApi; // section 9
  close(): Promise<void>; // section 3.3
  capabilities(): Promise<Result<Capabilities>>;
  limits(): Promise<Result<readonly QuotaReading[]>>; // the last known remaining quota; empty when not known
}
```

- `Crm` has `users`, `companies`, `contacts`, `leads`, `deals`, `pipelines`, `tasks`, `calls`, `meetings`, `notes`,
  `emails`, `fields`, `changes`, `capabilities()`, `limits()` and `close()`. All are always present.
- Every object type has the same operation set: `list`, `all` (async iterator over every page), `get`, `create`,
  `update`, `delete`, `search`, `listDeleted`. Leads also have `convert`. Every method always exists. One the
  connector does not support returns `unsupported` before anything is sent.
- `capabilities()` says beforehand, in data, which operations and which fields work on this connection. What it lists
  works. What it does not list returns `unsupported`, never a silent no-op: a write that names a field the connection
  cannot write returns `unsupported` with that field in `issues`.
- There is no way to call the vendor's API directly and no raw vendor record. When the interface lacks something, it
  is added in generic terms (spec change) or reported as unsupported.
- Branded types (`RemoteId`, `Decimal`, `Instant`) appear only in what the library returns. A caller passes plain
  strings, so ids and dates read from the application's own database need no conversion.
- Every call validates its input with the unified write schema before anything goes out, so plain JavaScript callers
  get the same protection as TypeScript callers. Invalid input returns `validation_failed` with paths.
- Every value a connector returns is validated against the unified read schema before the client sees it. A failure
  returns `response_invalid`; the connector, object and path go to the operator's log at error level. A record that was
  written but cannot be checked afterwards also returns `response_invalid`, never a retryable error, because the write
  was done and repeating it could do it twice.
- A `Crm` can stay open and be shared by many calls. An application that removes a connection closes the `Crm`s it has
  open for it.

### 3.7 Connector versions

A vendor can have several API versions live at once. A connector ships one adapter per supported version, and each
adapter maps to the same unified model. A version is a named, tested set: one adapter may use different vendor API
versions for different objects.

- The version's name is in the saved connection, from the connector's default or the `defaultVersion` option at setup.
  It decides every later call, so connections move one at a time.
- Record ids, field keys and the meaning of values are the same in every version of one connector. Where the vendor
  changes them, the connector translates.
- A cursor carries the version that made it, and is finished by that version even after the connection moves.
- Removing a version from a connector is a breaking release of that connector.

`inspect` and `change` are for the operator. Both are pure. `change` returns a new saved value with another version or
other limits, and leaves the one passed in as it was. A version the connector does not have returns `validation_failed`.

- `ConnectionSummary` (`unified-model.md` section 10.2) has the connector, version, account and limits. It never
  has credentials.
- The operator saves the result of `change` inside the same `update` function, so it cannot overwrite a refresh. A `Crm`
  that is already open keeps its version and limits until it is closed.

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
- A response that `classify` calls `auth_required`, on a request with an OAuth grant, triggers one forced refresh of the
  grant and one retry of the request, through the coordination in 3.4. When the new token is refused too, the call
  returns `auth_required`, and the next call tries again. With an API key grant, `auth_required` is returned at once,
  and so it is by every later call on that `Crm`.
- A request and its retries have one `reference`. The operator gets one diagnostic for them, when they have failed.
- A network failure or a timeout is retried under the same rules, because the vendor may have done the write.
- Each attempt has its own timeout, 30 s by default, which includes the wait for the limiter.
- The limits apply to requests with the grant. Sign-in and refresh requests do not wait for the limiter.

### 4.3 Limiter

- Connectors declare limit rules in their manifest: `{ scope: 'tenant' | 'grant' | 'app', kind: 'rate', limit,
windowMs }` or `{ scope, kind: 'concurrency', limit }`. Daily quotas are declared for documentation and are not
  enforced by waiting; the vendor's quota response maps to `quota_exhausted`.
- The default limiter is in memory: a sliding window per rate rule and a semaphore per concurrency rule, keyed by
  connector, scope and scope id (the tenant, or the grant's `authorizationId`). The counts live in the `Limiter`. A
  `Crm` has its own unless the application passes one in. An application that has several `Crm`s open for one account
  passes the same limiter, made with `createLimiter`, to each. A rule with `operations` applies only to requests with
  one of those operation names, in addition to the rules without `operations`. A rule with `credentialKinds` applies
  only to connections whose credentials are of one of those kinds.
- The limiter is an interface with one method, `acquire(limits, signal)`. Each limit has a `key` that core builds from
  the connector, scope, scope id and rule, so a limiter only counts by key and knows nothing about connections. A host
  running many processes can supply a shared one (for example backed by its database or cache).
- The operator can override a connection's limits (`change`), because some vendors' limits depend on the customer's
  plan or edition (recorded per vendor in `connectors.md`).
- Where a vendor reports remaining quota in response headers, the connector's `classify` passes it on and core
  keeps the latest reading of each kind in the `Crm`, so a client can read `crm.limits()` before a large sync.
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
  the capability is absent and hosts reconcile with a full list. A `since` further back than `deletedWindowDays` returns
  `unsupported` with `since` in the issues, never a part of what was asked for.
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
- A search value with nothing left to compare after that (a phone with no digits, only spaces) returns
  `validation_failed` before any vendor call. It would otherwise match every record whose value is empty.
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
- Core caches definitions per object type for `fieldCacheTtlMs` (default 10 minutes), in memory, inside the `Crm`.
  `crm.fields.refresh(objectType)` drops the cache entry. A write that the vendor rejects because of an unknown
  field drops the entry too, so the next call sees the admin's change.
- A record or a write can fail the checks of section 6.2 only because the cached definitions are older than an admin's
  change, such as a new field or option. When a check against cached definitions fails, core loads the definitions
  again once and repeats the check before it reports anything.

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
  read-only field, a value of the wrong type, an enum option that does not exist, or a value past the definition's
  `maxLength` or `decimals` returns `validation_failed` with the field key in the path.
- `list` and `get` accept `fields?: readonly string[]` to request only some custom fields, for vendors where asking
  for every field is slow or limited. Without it, every field is returned. Core drops the custom fields a connector
  returns that were not asked for, so the result is the same for every connector. A key that no definition has returns
  `validation_failed`.

## 7. Errors

Expected outcomes return `Result<T>`:

```ts
type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: CrmError };
```

`CrmError` and its codes are in `unified-model.md` section 9. An error says what happened in Gimble's terms only. It
carries a `reference`, and the vendor's side of the story goes to the operator under the same reference (section 8).

Throws are reserved for:

- `UsageError`: the caller broke a rule the types state (for example invalid connector
  options).
- Bugs. Core catches nothing it cannot classify.

## 8. Logging and hooks

- Logger: `debug`, `info`, `warn`, `error`, each `(event: string, fields: Readonly<Record<string, string | number |
boolean>>)`. Events are stable snake_case names (for example `grant_refresh_failed`).
- `onRequest({ connectorId, connectionId, operation, status, attempt, durationMs })` for metrics. `status` is absent
  when no response arrived.
- `onDiagnostic({ reference, connectorId, version, connectionId, operation, errorCode, vendorStatus, vendorCode,
vendorMessage })` for every error a call returns. The logger gets the same event without `vendorMessage`, because
  vendors can echo customer data in messages; an operator who wants the message handles the hook.
- Logs and hooks are for operators. The docs tell hosts not to feed them back into client code.
- Hooks are awaited for at most 5 s and their failures are logged, never propagated into the data call.

## 9. Changes

A CRM can tell the application that records have changed, by sending a request to an address of the application. The
application starts a watch on a connection, and passes every request it receives to one function.

```ts
interface Crm {
  readonly changes: {
    watch(input: { address: string; objectTypes: readonly ObjectType[]; replaces?: string }): Promise<Result<Watch>>;
    stop(input: { watch: string }): Promise<Result<void>>;
  };
}
interface Watch {
  readonly watchId: WatchId; // in the address of every request
  readonly watch: SavedWatch; // opaque; holds a secret; the application stores it under watchId
  readonly endsAt?: Instant; // when the CRM ends the watch by itself
  readonly steps?: readonly WatchStep[]; // what a person must do at the CRM first: { text, values: { label, value }[] }
}

receiveChanges({ ...target, request, findWatch }): Promise<Result<readonly RecordChange[]>>;
// request: { method, url, headers, body: Uint8Array }; findWatch(watchId): Promise<string | undefined>
```

- A change says which record changed and how, never what is in it (`RecordChange`, unified-model section 8). The
  application reads the record with `get`, or syncs with `modifiedSince`. A change can arrive twice, late or out of
  order, and one can be lost, so a sync with `modifiedSince` still runs now and then.
- `capabilities().changes` lists the kinds of change by object. An object that is not listed returns `unsupported` from
  `watch`. When nothing is listed, `changes` is absent.
- One address serves every connection of a target. Core adds `?watch=<watchId>` to it.
- Core makes the secret of a watch and keeps it in the `SavedWatch`. The `watchId` alone proves nothing.
- Some CRMs prove a request with a secret of the operator's app and call one address for all accounts. The operator sets
  that address up at the CRM once. `watch` then sends nothing, and `receiveChanges` does not call `findWatch`. The
  application's code is the same.
- A CRM that has no API for this can still have a page where an administrator sets it up. `watch` then sends nothing and
  returns `steps`: texts to show to that administrator, with the values to enter, the secret included. The application
  shows them whenever they are present, for any CRM. `stop` cannot undo them, but a request is refused once the
  application has forgotten the watch.
- The account of a change comes from the watch. A request that names another account is refused. Without a watch it comes
  from the request, which the app's secret has proven.
- `receiveChanges` sends nothing and never throws for a request. One without a valid proof, or for a watch that does not
  exist, returns `permission_denied`. One that cannot be read returns `response_invalid`. A `findWatch` that throws
  returns `unavailable`. Secrets are compared in constant time.
- It gives only changes of the objects the watch is for, and each change once.
- `replaces` starts the new watch before it stops the old one, so no change is missed. The application keeps the old one
  until its `endsAt`, or for a day, because requests for it can still arrive. When the old one cannot be stopped, the
  new one still counts, and the operator is told.

## 10. The optional layer for an application's server

`@gimble/server/app` holds what most applications write themselves around section 3: sign-in routes and stored
connections. Nothing else in the library uses it, and an application can do without it. It adds no dependency.

```ts
createApp({ publicUrl, returnTo, storage, keys, target, onChanges?, ...runtime }): App;

interface App {
  handle(request: Request, caller: { user: string; owner: string } | undefined): Promise<Response>;
  open(i: { owner: string; connectionId: string }): Promise<Result<Crm>>;
  connections(i: { owner: string; after?: string }): Promise<readonly ConnectionInfo[]>;
  disconnect(i: { owner: string; connectionId: string; force?: boolean }): Promise<Ended<void>>;
  watch(i: { owner: string; connectionId: string; objectTypes: readonly ObjectType[] }): Promise<Ended<{ endsAt?; steps? }>>;
  unwatch(i: { owner: string; connectionId: string }): Promise<Ended<void>>;
  options: { set(i): Promise<Ended>; list(i): Promise<readonly string[]>; delete(i): Promise<boolean> };
  maintain(): Promise<{ renewed: number; signInNeeded: readonly Owned[]; failed: readonly Owned[]; watchesFailed: readonly Owned[] }>;
}
```

There are three parts, and the outer two do not know each other:

- A package for a web framework turns the framework's request into a `Request`, says who the caller is, and sends the
  `Response`. It decides nothing.
- `createApp` holds every rule: who may do what, what is encrypted, when something ends.
- A package for a database implements `Storage`: `insert`, `read`, `change`, `list` and `due`. It sees a collection, an
  id, an owner, encrypted text and a time, and never what they mean. `change` runs its work alone on one key in every
  process and at most once. `storageChecks` of the testkit has one check for each rule.

Routes, under `publicUrl`:

| Route                     | What it does                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------ |
| `POST /setups`            | Starts a setup from `{ target }`, or `{ connectionId }` to sign in again.                              |
| `GET /setups/:id`         | The step a setup is at.                                                                                |
| `POST /setups/:id`        | Takes the answers to a form.                                                                           |
| `GET /callback`           | Takes the browser back from the CRM, and sends it to `returnTo` with `connection`, `setup` or `error`. |
| `GET /connections`        | The connections of the caller's customer, 100 at a time; `?after=` an id gives the next ones.          |
| `DELETE /connections/:id` | Disconnects. `?force=true` deletes even when the CRM cannot be told.                                   |
| `POST /changes`           | Takes the changes that a CRM reports, when there is an `onChanges`.                                    |

Rules:

- Everything stored is encrypted with AES-256-GCM and bound to its collection, id and owner, so a value copied to
  another row does not open. The first key encrypts and all of them decrypt, so keys can be changed.
- An answer never holds a token, a saved connection or a saved setup. Every answer says `no-store`.
- A setup belongs to the person who started it, and ends after 30 minutes. For anyone else it does not exist, and
  neither does a connection of another customer.
- The answers to a step are taken under the lock of the setup, so a sign-in code is sent to the CRM once.
- A request that changes something must have the `Origin` of `publicUrl`. No address is taken from a header.
- The refresh of a connection is saved inside `change` (section 3.4).
- `disconnect` ends the sign-in at the CRM first. When the CRM cannot be reached, the connection stays and the error is
  returned, unless `force` is set. A CRM that cannot end a sign-in, or has ended it already, is no obstacle.
- A stored connection that no key opens is left out of the list and named in the operator's log. `force` deletes it.
- `options` stores connector options that a customer brings, such as a client id of its own. `set` checks them with the
  connector first, and nothing gives them back except to the application's `target` function, whose third argument they
  are. That function decides how they combine with the application's own. No route changes them, because only the
  application knows who is an administrator.
- `POST /changes` receives the requests of section 9 and is the one route without a caller: the request proves itself. It
  answers 200 after `onChanges` has stored the changes, 401 without a valid proof, and 500 otherwise, so the CRM sends
  them again. Without `onChanges` there is no such route, and `watch` throws.
- A connection has one watch. A new one takes its place, and requests for the old one count for another day. `maintain`
  replaces a watch when half its time is over. One server takes each watch, and a failure is tried again after an hour.
- When a CRM calls one address for all accounts, that address is `<publicUrl>/changes?target=<name>`. Every connection
  that watches the account gets the changes. `target` is called without an owner for it, so options that a customer
  brought cannot be used there.
- `disconnect` ends the watch first, then the sign-in.
- `maintain` renews connections that were not refreshed for 7 days, and deletes setups that ended. A connection that
  fails is tried again after a day. It looks at 100 of each at a time and starts no timer: the application calls it.
- An error of the storage is thrown to the caller, because only the application can say what it means.
