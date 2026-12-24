# Gimble

Gimble is an open-source TypeScript library that puts one interface in front of many CRM systems. A host
application passes in the connectors it uses, links any number of its customers' CRM accounts (each through the CRM that
customer uses), and then reads and writes users, companies, contacts, leads, deals, pipelines, tasks, notes, calls
and meetings, including each customer's custom fields, through one set of types, whichever CRM is behind each link.

- `@gimble/server` holds everything that is the same for every CRM. The package `gimble` holds no code: it passes on what
  `@gimble/server` exports, at the same version.
- Each connector package (`@gimble/salesforce`, `@gimble/hubspot`, ...) is the only code that knows one
  vendor's API. It translates between that vendor's language and the unified model.
- The packages ship ESM, CommonJS and type declarations, so TypeScript and plain JavaScript (`import` or
  `require`) projects use the same package.

The full specification is in `.agents/`. This file holds the rules that apply to every change, and the manifest
of which spec file to read for which work.

## Status

The scaffold (M0), the unified model (M1), the custom field checks (M2), the core runtime (M3) and the testkit with
its fake connector (M4) are done. The HubSpot connector (M5) is released for every object whose specifics are settled,
and waits for a sandbox. Work follows `.agents/roadmap.md` milestone by milestone, in order, except that a connector
milestone may start while the one before it waits for a sandbox.

## Manifest: read before acting

| Read                            | When                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `.agents/architecture.md`       | Before any work on `@gimble/server`, and before deciding where any piece of logic lives.                      |
| `.agents/unified-model.md`      | Before writing or changing a unified schema, a type, a mapping to or from a vendor, or custom field handling. |
| `.agents/connector-contract.md` | Before writing or changing a connector, the connector interface, or the testkit.                              |
| `.agents/connectors.md`         | Before working on one specific connector: the decisions already made for that vendor.                         |
| `.agents/vendors/<vendor>.md`   | Before writing code against a vendor's API: research notes with a source URL per fact.                        |
| `.agents/build-and-test.md`     | Before changing packaging, build, lint, test setup, CI, dependencies, or the metrics.                         |
| `.agents/roadmap.md`            | Choosing the next piece of work, or deciding whether a milestone is done.                                     |
| `.agents/vendors/prior-art.md`  | Considering reuse of an existing open-source project or spec.                                                 |
| `.agents/procedures.md`         | Adding a feature, fixing a bug, adding or dropping a Node.js line, or releasing.                              |

## Rules for every change

### Design is settled here; questions come back

- The spec in `.agents/` is the design. Build what it says.
- Engineering choices inside the design (how a function is structured, how a test is made fast) are yours.
- A question the spec does not settle (a new public type, a new field in the unified model, a new error code, a
  change to a contract, wording a user of the library will read) is not answered in code. Stop, write the question
  down with a recommendation and the evidence, and bring it to the project owner.
- When code and spec disagree, the spec wins until the owner changes it. When the spec is wrong, say so; do not
  quietly code around it.

### Read the vendor's manual

- Never guess an API specific: endpoint, parameter, default, limit, format, status code, error shape, field.
- `.agents/vendors/` holds research notes with a source URL per fact. They are a starting point. Before coding a
  specific, open the vendor's official page named in the note and confirm it.
- A specific marked "NOT STATED IN DOCS" or listed as unsettled in `.agents/connectors.md` is settled by a real
  call against a sandbox, never by assumption. Until then the feature that depends on it is not done, and the
  milestone report names it.
- Each mapping module names, in a comment at its top, the vendor pages it was written from.

### TypeScript

- `strict` plus `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noImplicitOverride`,
  `noPropertyAccessFromIndexSignature`, `useUnknownInCatchVariables`.
- No `any`. No type assertions (`as`, `<T>x`, non-null `!`). No `@ts-ignore` or `@ts-expect-error` outside tests.
- `unknown` appears only at the trust boundary: the one core function that turns vendor bytes into a value and
  hands it to a zod schema, and catch variables. Lint enforces this with an allowlist.
- zod schemas are the single source of truth. Every public data type is `z.infer` of a schema, or `z.input` where the
  caller passes it in. Never write a type by hand that a schema already describes.
- All data is `readonly`. Functions never modify their inputs; they return new values.
- No classes for data. Data is plain objects that survive JSON. Classes are allowed for stateful runtime parts
  (limiter, handles) when they make the code simpler.
- Exhaustive handling of every discriminated union, checked by the compiler (`satisfies never` in the default
  branch).
- No recursion of any kind: not direct, not mutual, not bounded. Use loops or an explicit stack. Recursive type
  aliases are also avoided; trees are represented as flat lists with depth and parent index.
- Expected outcomes (not found, rejected, rate limited, unsupported) are typed results, never throws. A throw
  means a programming error by the caller or a bug in Gimble.

### The client never knows which connector it has

The measure of success: for any correctly written client of the unified interface, the connector can be swapped at any
time, and the client works 100% with whatever part of the interface the new one supports, with no change to its code.

- Every connector implements the one contract in `.agents/connector-contract.md`, with no additions.
- Only the operator's config names a connector. `connect` is the factory: it assembles the connector, version and
  credentials and returns a `Crm`, whose type is the same for every connection.
- No vendor name, type, code, message, raw record, API version or rule reaches the client, and there is no way around
  the interface to the vendor's API. Vendor details for diagnosis go to the operator's log and hooks.
- What a connection supports is data the client reads (`capabilities()`). What is listed works; anything else returns
  `unsupported`.
- Several versions of a vendor's API can be live at once. They are adapters inside the connector, chosen per connection.
- The testkit's generic client runs unchanged against every connector and version. One that fails it does not ship.

### Code only, no data

- The library owns no data. Nothing is kept at module level, and nothing is read from or written to a database, file or
  environment variable.
- There is no library object to create first, no registry of connectors, and no list of open handles.
- The application passes in what a handle needs, the connector included, and keeps what it wants to keep. State lives in
  memory inside a handle and is gone when the handle is closed.
- Exported functions are named for what they do (`connect`, `startSetup`), never for the library. A connector package
  exports its connector as a constant under the vendor's name (`hubspot`). Consumers import a package as a namespace or
  rename the import.

### Boundaries

- Core never contains a vendor name, endpoint, field name, status code or quirk. If core needs to know about a
  vendor behavior, the connector contract gets a generic concept for it, decided in the spec first.
- Connectors never implement what core already does: retries, rate limiting, token refresh coordination,
  pagination loops, custom field value conversion, validation of unified output.
- A problem is never fixed by moving it across the core/connector boundary. Fix it on the side that owns it.

### Tests

- Test first: write the test, see it fail, make it pass, commit.
- Layers, lowest first: unit tests (one piece, mocks for what it talks to), then contract tests (verified pieces
  together, a few values that exercise every part of the contract), then the layer above.
- About ten tests per unit: first what has failed, then what is likely to fail. Never test what cannot fail or
  what another test covers.
- Tests are fast: no network, no real timers, no sleeps. The clock and the network are injected mocks. A slow test
  is a defect.
- Never rely on timing for order, in code or tests. One step waits for a signal that the step before it is done.
- A test that passes only sometimes is a bug. Find the cause; never rerun until green.

### Metrics ratchet

- `metrics.json` records coverage, test count, test run time, lint warnings, stray packed files, and packed size
  per package, measured by `npm run metrics`.
- A change may hold or improve every metric. A change that makes one worse is reported (metric, before, after,
  why) and needs the owner's explicit approval before merge.

### Dependencies

- The dependency list is in `.agents/build-and-test.md`. A dependency that a requirement of the project needs is
  added in the change that needs it, as a row in that list. Any other addition, a replacement, and an upgrade across
  a major version need the owner's approval first.
- Everything installs into the repo (`node_modules`). Nothing is installed globally.

### Generic, public, safe

- The project's home page is `https://bluerival.com/oss/gimble`, and each connector's is
  `https://bluerival.com/oss/gimble/<connector>`. The publisher named in LICENSE and package
  metadata is the only company named anywhere in the repo.
- This repo is public. Apart from the publisher, nothing in it names a company, a customer, an account id, a host,
  or a business decision. Examples use invented names.
- No secrets, tokens or real customer data in code, fixtures, logs or tests. Fixtures recorded from a sandbox are
  scrubbed of tokens, ids that identify a real tenant, names, emails, addresses and amounts that came from a
  person.
- Nothing in this repo refers to a file that exists only on one person's machine.

### Code quality

- DRY within this repo: every fact has one place. Do not merge code that only looks alike; merge only the same
  fact. Never remove duplication by adding flags, modes or indirection.
- Low coupling, high cohesion, small modules. Side effects live at clear edges (HTTP, clock, the functions the
  application passes in).
- New code leaves the code it touches at least as clean as it found it.

### Writing

- All text (docs, comments, error messages, commit messages) is plain, direct English.
- ASCII characters only. No em dashes, no curly quotes.
- Error messages say what happened and what the caller can do, without blaming.

### Work

- Small commits, one per working step, each with passing tests.
- Work on a branch; changes reach `main` through a pull request with green checks.
- Publishing to npm and pushing tags are the owner's decisions.
- npm names: `@gimble/server` for core and `@gimble/<name>` for every other package. All code and documentation uses
  these names. `gimble` is only a short name that points to `@gimble/server`.
- The npm organization `gimble` owns the `@gimble` scope.

## Commands

| Command                                    | What it does                                                                                                                                                                 |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run build`                            | Builds every package: ESM, CommonJS and declarations.                                                                                                                        |
| `npm test`                                 | Unit and contract tests of every package.                                                                                                                                    |
| `npm test -w <package name>`               | Tests of one package.                                                                                                                                                        |
| `npm run test:live -w @gimble/<connector>` | Live tests against a vendor sandbox. Needs sandbox credentials in env vars. Never part of `npm test`.                                                                        |
| `npm run lint`                             | oxlint and type check.                                                                                                                                                       |
| `npm run check:package`                    | publint, Are The Types Wrong and the source map check on every built package, the packed tarballs installed into an empty project and loaded, then the `examples/` projects. |
| `npm run metrics`                          | Measures the metrics and compares them with `metrics.json`.                                                                                                                  |
