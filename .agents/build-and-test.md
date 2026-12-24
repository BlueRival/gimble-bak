# Build, packaging and tests

## 1. Toolchain

- Development, the build, lint and the metrics run on Node.js 26, which `.nvmrc` names. The published packages
  support every Node.js line the Node.js project still maintains (https://github.com/nodejs/Release): 22, 24 and
  26 on 2026-12-19. `engines` is `^22.12.0 || ^24.0.0 || >=26.0.0`: 22.12.0 is the oldest release of 22 that
  vitest supports, so every release `engines` allows can be tested. CI runs the build, the tests and the examples
  on the oldest allowed release and the latest release of each line, on Linux x64 only: no code depends on the
  operating system or processor (checklist F6; the reason is beside the matrix in `ci.yml`). A line is added when
  it is released and dropped at its end of life.
- `@types/node` follows the major version of the oldest supported line, so the compiler flags any Node feature
  newer than that line.
- npm workspaces. One `package-lock.json` at the root.
- TypeScript, compiled by `tsc` only. No bundler.

## 2. Dependencies

Runtime (published packages):

| Package  | Used by                                           | Why                             |
| -------- | ------------------------------------------------- | ------------------------------- |
| `zod` ^4 | core (dependency), connectors (peer through core) | Schemas and runtime validation. |

Development (root `devDependencies`):

| Package                         | Why                                                                                                                                     |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `typescript`                    | Compiler.                                                                                                                               |
| `vitest`, `@vitest/coverage-v8` | Tests and coverage.                                                                                                                     |
| `fast-check`                    | Property tests of every function that reads input from outside (checklist E11).                                                         |
| `oxlint`, `oxlint-tsgolint`     | Lint, including the rules in section 5. The second one runs the rules that read types.                                                  |
| `prettier`                      | Formatting, checked by `npm run lint`.                                                                                                  |
| `@types/node`                   | Node types.                                                                                                                             |
| `publint`                       | Checks package.json and exports of each built package.                                                                                  |
| `@arethetypeswrong/cli`         | Checks types resolve for ESM and CommonJS consumers.                                                                                    |
| `yaml`, `zod`                   | `scripts/site.mjs` checks `site/` against the website's folder format, with the YAML parser and schema library the website itself uses. |

A dependency that a requirement of the project needs may be added in the change that needs it, as a row in this
table, when it installs into the repo only. Any other addition, a replacement, and an upgrade across a major version
need the owner's approval first. No mock HTTP library: tests use the testkit's mock fetch.

## 3. Package layout and output

Each package:

```
packages/<name>/
  package.json
  tsconfig.json          extends ../../tsconfig.base.json; type checks src and test, writes nothing
  tsconfig.esm.json      builds src into dist/esm
  tsconfig.cjs.json      extends tsconfig.esm.json: module CommonJS, outDir dist/cjs
  src/
  test/
  dist/                  build output, not committed
    esm/                 ES modules and .d.ts
    cjs/                 CommonJS and .d.ts, plus package.json {"type":"commonjs"}
```

`package.json` of a published package:

```json
{
  "type": "module",
  "main": "./dist/cjs/index.js",
  "types": "./dist/cjs/index.d.ts",
  "exports": {
    ".": {
      "import": { "types": "./dist/esm/index.d.ts", "default": "./dist/esm/index.js" },
      "require": { "types": "./dist/cjs/index.d.ts", "default": "./dist/cjs/index.js" }
    }
  },
  "homepage": "https://bluerival.com/oss/gimble",
  "repository": { "type": "git", "url": "git+https://github.com/BlueRival/gimble.git", "directory": "packages/<name>" },
  "bugs": { "url": "https://github.com/BlueRival/gimble/issues" },
  "license": "MIT",
  "files": ["dist", "src", "README.md", "LICENSE"],
  "sideEffects": false
}
```

`homepage` is the page of that package: `https://bluerival.com/oss/gimble` for core, and
`https://bluerival.com/oss/gimble/<name>` for every other package, where `<name>` is the package name without the
scope (`@gimble/hubspot` has `https://bluerival.com/oss/gimble/hubspot`).

Core has a second entry `./connector` for the connector contract, so hosts do not see connector-only exports in
autocomplete.

The build is two `tsc` runs per package plus writing `dist/cjs/package.json`. A small Node script in `scripts/` does
the last step; no extra dependency.

## 4. TypeScript configuration

`tsconfig.base.json`: `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noImplicitOverride`,
`noPropertyAccessFromIndexSignature`, `noFallthroughCasesInSwitch`, `useUnknownInCatchVariables`, `isolatedModules`,
`verbatimModuleSyntax` (off in the CommonJS build, which forbids it), `noImplicitReturns`, `noUnusedLocals`,
`noUnusedParameters`, `declaration`, `declarationMap`, `sourceMap`, `target` ES2025, `lib` ES2025. `fetch` comes from
the globals of `@types/node`, not from DOM types. ESM build: `module` and `moduleResolution` `NodeNext`. Source files
import with `.js` extensions.

## 5. Lint rules

`npm run lint` runs the Prettier check, oxlint with no warnings allowed, a check that no comment switches a lint rule
off (`scripts/check-suppressions.mjs`), the type check of every package, and the ASCII check. `npm run format` rewrites
every file to the Prettier style (`.prettierrc.json`: single quotes, 120 columns); recorded fixtures and `site/` are
left as they are (`.prettierignore`). An exception to a rule is an entry in `.oxlintrc.json`, with its reason beside it.
Tests alone may use `@ts-expect-error` with its reason, for the examples of wrong use that E9 asks for.

The linter is oxlint because it supports the latest TypeScript (checklist E7 and E9). gimble's own rules are in
`lint-rules/`, and oxlint loads them as a plugin. In the patterns of `no-restricted-imports`, `*` stops at a `/` and
`**` does not.

`.githooks/pre-commit` runs `npm run lint` before each commit (checklist E13). `npm install` turns it on for the
clone with its `prepare` script, which sets `core.hooksPath`; it needs no dependency. The formatter joins the hook
when one is approved (#14).

- The rules of typescript-eslint's `strict-type-checked` and `stylistic-type-checked`, listed by name, and oxlint's
  `correctness` category.
- `no-explicit-any`, `consistent-type-assertions` with `assertionStyle: never`, `no-non-null-assertion`: error.
- `method-signature-style: property`: a function member of an interface is a property, so destructuring it is safe.
  `consistent-type-definitions: interface`.
- Local rules `gimble/no-unknown` (the `unknown` type, outside an allowlist of files and caught values) and
  `gimble/injected-only` (`Date.now()`, `new Date()`, `Math.random()`), and `no-restricted-globals` for the other
  globals that are injected (timers, fetch, process), outside the edge file that wraps them.
- Size and complexity, the same for every file: `complexity` 8, `max-lines-per-function` 30, `max-statements` 15,
  `max-depth` 3, `max-nested-callbacks` 2, `max-params` 3, `max-lines` 500, and the local rule
  `gimble/max-line-length` 120. Cognitive complexity is not measured.
- A local rule `gimble/no-recursion` in `lint-rules/`: reports every function that can call itself through calls
  in the same file, directly, through `this.<name>`, or through a cycle of other functions. Names are resolved by
  scope. A callback passed to `then`, `catch`, `finally`, `addEventListener` or a timer runs later from the event loop
  and does not count; neither does a function that is returned or stored. Recursion across files is an import cycle.
- A local rule `gimble/package-boundary`: a relative import may not leave the package of the importing file.
- A local rule `gimble/no-vendor-name`: a string or template in the source of core or a connector may not contain a
  vendor's name, because such text can reach the client. Comments and identifiers may. `manifest.ts` and `setup.ts`
  name the CRM on purpose and are left out. A message says "this CRM" instead.
- `no-restricted-imports`: core may not import any connector; nothing imports a package's inner paths, only its
  published entry points (`@gimble/server`, `@gimble/server/connector`, `@gimble/<name>`).
- Tests differ in four rules: `max-lines-per-function` is off, `max-nested-callbacks` is 4, `require-await` is off
  (mocks implement async contracts with plain values), and `no-unsafe-assignment` and `no-unsafe-argument` are off
  (the matchers of vitest are typed `any`, and tests pass input of the wrong type on purpose). Type tests in
  `test/types/` also allow lines written to fail the type check.
- A check that every tracked file except `package-lock.json` is ASCII: `scripts/check-ascii.mjs`.

## 6. Tests

Layers:

1. Unit tests next to each module's concern, in `test/unit/`. Pure functions with plain values; runtime parts with the
   mock fetch and the fake clock. Examples: decimal conversion, custom field checks, search normalizers, cursor
   encoding, retry delay computation, limiter window math, refresh coordination with a mock `update`, each mapper with
   each fixture.
2. Contract tests in `test/contract/`: core runtime with the testkit's fake connector; the testkit's checks, setup
   loop and live suite on the real core runtime; the generator's 1000-seed sweep against the unified write schemas;
   each real connector with `runConnectorContract` and its fixtures. A test that runs real pieces together, with no
   mock between them, is a contract test.
   Type tests in `test/types/` are compiled by `npm run lint`, never run: `model.ts` checks the inferred types of the
   model, and `api.ts` holds wrong uses of the public API. Each line of wrong use follows `@ts-expect-error <why>`, so
   the type check fails when a marked line compiles, and any other error fails it too.
3. Package tests: `npm run check:package` runs publint and Are The Types Wrong on each built package, then
   `npm run check:maps` (every source a packed source map names is a file in the same package, so debuggers and
   editors that follow a map find the TypeScript source), then `npm run check:packed`: each published package is
   packed as npm would publish it, the tarballs are installed into a new empty project, and every entry point in
   `exports` must load with `import` and with `require` and give the same export names both ways. Which files a
   tarball holds is checked by the `strayFiles` metric. Then `npm run check:examples`: the three `examples/`
   projects import the built packages through their published entry
   points (strict TypeScript compile with library checks on, `node` ESM run, `node` CommonJS run).
4. Live tests (`test/live/`, `npm run test:live`): opt-in, against vendor sandboxes, need env vars named in each
   connector's README. Each calls the testkit's `runLiveSuite` (`connector-contract.md` section 10). They settle
   unsettled specifics and record new fixtures (scrubbed). Never run in `npm test` or
   in CI by default.

Required cases for refresh coordination (core), each with a fake clock and a mock `update` that runs one at a time:

- two concurrent calls on one `Crm` cause one vendor refresh;
- two `Crm`s with the same saved connection and the same `update` cause one vendor refresh;
- `update` throwing after the vendor issued a token returns `unavailable`, and the next call saves that token before it
  sends anything and without a second refresh;
- `update` running `work` twice causes one vendor refresh;
- a saved value with another `authorizationId` wins over the one in memory; a lower `revision` never does;
- a version or limits changed by the operator during a refresh are still in the saved value afterwards;
- `invalid_grant` returns `auth_required`, and later calls return it without a vendor call;
- an API key grant never refreshes, and a `401` on it returns `auth_required`.

Required cases for setup and handles (core):

- a form, redirect and account choice in sequence end in one saved connection;
- an expired setup, and a `state` that belongs to another setup, are refused without a vendor call;
- a saved value that was cut short or edited returns `validation_failed` and never throws;
- signing in again to a different account is refused; to the same account it keeps the version and limits;
- `crm.close()` during a data call returns `aborted`; during a refresh it waits until the new token is saved;
- a closed `Crm` sends nothing, and a `Crm` opened after it starts with an empty field cache and limiter;
- two `Crm`s that were given one limiter share its counts, and two that were not do not;
- a saved connection from another connector is refused;
- two connections through one connector, with different versions, each use their own version.

Required cases for fields (core):

- every `FieldType` value passes against a matching definition and fails against every other type;
- an `enum` value with an inactive option passes on read and fails on write; an unknown option fails both;
- a write naming an unknown key or a read-only field fails with the key in the issue path;
- the field cache serves a second call without a connector call, expires after `fieldCacheTtlMs` on the fake clock,
  and is dropped after a vendor "unknown field" error;
- a value that fails against cached definitions is checked once more against fresh ones: it passes when an admin added
  the field or option, and fails after exactly one reload when nothing changed;
- the search normalizers on their edge cases: mixed case email, phone with country code and punctuation, domain with
  scheme, `www.` and a trailing slash, name with surrounding spaces.

Required cases for the host check: an exact host, a `*.` suffix match, the bare domain against a `*.` suffix (refused),
a look-alike host (`api.example.com.evil.test`), `http:`, and a URL with user info.

Speed: the whole `npm test` stays under 10 seconds on a laptop; any single test over 100 ms is a defect. No real
timers, network or file system writes in unit tests. Test files share their modules (`isolate: false` in
`vitest.config.mts`), so each worker builds the schemas once in place of once per file. That is safe because the library
keeps no module state and no test mocks a module or replaces a global; a test that must do either changes this first.

Coverage: thresholds in `vitest.config.mts` start at 90 percent lines and branches for core, its testkit included, and ratchet up.
Connectors start at 85 percent.

## 7. Metrics

`metrics.json` at the root holds, per package: line and branch coverage of its `src`, the number of its tests, the sum
of their run times in milliseconds, its lint problems (target zero), its stray files, and its unpacked size (`npm pack --dry-run`). A stray file is
a packed file that is not `package.json`, `README.md`, `LICENSE`, `dist/cjs/package.json`, or the code, declarations
or source maps built from a file in `src`, or that `src` file itself.
`npm run metrics` (`scripts/metrics.mjs`) measures and prints each metric next to its recorded bar, plus tests per
second per layer against the floors of the coding standard: at least 100 for unit tests, and at least 10 for contract
tests (`test/contract/`), which wire real pieces together. It exits 1 when any metric is worse than recorded, or a package is missing on either
side. Coverage, lint problems and stray files may not get worse at all. The unpacked size is reported and never fails,
because it grows with every feature; the stray file count catches a package that ships what it should not. Test run time is reported per package and
fails only when the run times of all packages together pass 2 minutes; below that it is not a concern. It fails only
on a developer's machine: CI runs `npm run metrics -- --other-machine`, which reports the total without failing on
it, because a runner's speed depends on GitHub and not on the code. Tests per second still fails below either floor there. The test count is reported and never fails on its own: fewer, better tests
are allowed, and coverage guards against losing what they covered.

How long CI takes is ratcheted on its own, in `.github/test-time.json` (`limitMinutes`, at most 10). The `time`
job reads the run's jobs from the GitHub API and reports, from the first job created to the last job completed,
the time against the limit: a warning when over it, and a notice saying how far the limit can come down when the
median of the last 5 successful runs on main is a whole minute under it. One fast run never lowers the limit: most of
a run's time is the wait for runners, which varies from one run to the next. It never fails the run, because waiting for runners depends on GitHub, not on the code.
Lowering the limit is a change to that file (`scripts/test-time.mjs`).

The repository has metrics of its own, in the `repository` block of `metrics.json`, measured by
`npm run metrics:repository` (`scripts/metrics-repository.mjs`): open vulnerabilities (`npm audit --package-lock-only`,
target zero), the score OpenSSF Scorecard publishes for the repository, and the minutes from the last release's merge
(the commit time of its tag) to its published GitHub release. The release time fails only past twice the recorded value,
because most of it is the wait for runners. `notMeasured` names each metric that has no number yet and why, such as
the Best Practices level until the project is registered. When Scorecard's service does not answer (a 404, a 5xx or no
connection), the score is reported as not measured, with a warning on the run, and the run does not fail. This command needs the network, so it is apart from the
offline `npm run metrics`. It runs in `scorecard.yml` after each analysis, on push to main and weekly, not on pull
requests: an advisory published against an existing dependency, or a lower score, is a change outside the pull
request. The `audit` job in `security.yml` gates pull requests on vulnerabilities: it runs
`npm audit --package-lock-only --audit-level=moderate` on every pull request and push to main, and is a required check.
`npm run metrics:repository -- --update` records every repository value that improved.

`npm run metrics -- --update` moves each recorded value to the measured one where it improved, and records a new
package as measured. Improving a metric updates the file in the same commit.

## 8. CI

GitHub Actions workflow (`.github/workflows/ci.yml`), on pull request and push to main:

- `check`: on the Node version `.nvmrc` names, `npm ci`, `npm run lint`, `npm run build`, `npm test`,
  `npm run check:package`, `npm run metrics -- --other-machine`.
- `test`: `npm ci`, `npm run build`, `npm test`, `npm run check:examples` on the Node.js releases and systems
  section 1 names.
- `matrix` ("Test matrix"): passes only when every `test` job passed.
- `time`: after the others, how long the run took (section 7).

The rule set of `main` requires, by name: `check`, `Test matrix`, `Version`, `Pull request description`,
`Known vulnerabilities (npm audit)`, `Dependency review`, `Static analysis (CodeQL, actions)` and
`Static analysis (CodeQL, javascript-typescript)`. A new required job is added there in the same change.

Third-party actions pinned to a commit SHA. No secrets in CI; live tests do not run there.

## 9. Release

Every published package (each workspace package that is not private) holds one version, the version of the
project. A workspace package that depends on a published package, private or not, depends on `^<version>`. Below
0.1.0 every change scope raises the patch number; from 0.1.0 on, `revision` raises the patch, `minor` the minor and
`major` the major. A major release needs the owner's explicit approval on its pull request.

Every merge into `main` is a release, made by the release queue, one pull request at a time:

- `.github/workflows/description.yml` checks the change scope and the change log of each pull request and shows
  the version a merge now would get.
- An admin approves the pull request's head commit, adds the label `release` to a pull request the admin opened, or
  runs the queue by hand for it (`gh workflow run release-queue.yml -f pull_request=<number>`).
  `.github/workflows/approval.yml` and `.github/workflows/release-label.yml` ring the queue through `workflow_run`;
  they hold no token. `pull_request_target` is not used: GitHub blocks it on public repositories by default.
- `.github/workflows/release-queue.yml` runs from `main`, and takes its scripts from the commit it comes from itself,
  so a merge during a turn changes neither. At the pull request's turn it puts the branch on top of
  `main`, adds one commit by the release bot that sets the version (`scripts/release/set-version.mjs`) and writes
  the change log entries into `CHANGELOG.md` and `site/pages/overview/history.md`, sets the check `Version`, waits
  for the required checks and merges. Only then does the next pull request get its turn. A required check that
  failed in this turn ends the turn. One that failed before the turn began, which GitHub still shows when the turn
  pushed no new commit, is run again once (`scripts/release/check-rules.mjs`).
- `.github/workflows/main.yml` tags the merge `v<version>`.
- `.github/workflows/release.yml` runs on the tag, in one queue: it checks the release order and that the tag is
  the merge of a pull request into `main`, runs lint, tests and package checks, publishes with npm trusted
  publishing, npm provenance and a GitHub build attestation, waits until npm shows the version, creates the GitHub
  release from the change log entries, and asks bluerival.com to deploy.

The steps to check a release are in `.agents/procedures.md`, section 4.

## 10. Documentation

- Root `README.md`: the README of the `@gimble/server` package, laid out as the OSS standard's C16 requires, with every link
  and picture as a full `https://` address. Packing `@gimble/server` copies it into the package (`prepack`), so it is
  written in one place and shown on both GitHub and npm. A connector list with a capability table generated from each
  connector version's features (`npm run docs:capabilities`) joins it once a connector is on npm.
- Each connector's `README.md`: app registration steps at the vendor, connector options, scopes, limits, known gaps.
- TSDoc on every public export.
