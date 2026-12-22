# Contributing to Gimble

Thank you for helping. This page says how to build and test Gimble and how a change reaches a release.

## Before you start

- Open an issue, or comment on an open one, before you start on a change. Say what is wrong or wanted.
- Report a vulnerability privately, never in an issue: see [SECURITY.md](SECURITY.md).
- Read [AGENTS.md](AGENTS.md). It holds the rules for every change, and points to the design in `.agents/`.

## Build and test

You need the Node.js version in `.nvmrc`.

| Command                 | What it does                                                                                                    |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| `npm ci`                | Installs the dependencies into the repository.                                                                  |
| `npm run build`         | Builds every package: ESM, CommonJS and declarations.                                                           |
| `npm test`              | Runs the unit and contract tests of every package.                                                              |
| `npm run lint`          | Runs oxlint and the type check.                                                                                 |
| `npm run check:package` | Checks every built package and the `examples/` projects.                                                        |
| `npm run metrics`       | Measures coverage, test count, test time, lint problems and stray files, and compares them with `metrics.json`. |

Write the test first, see it fail, then make it pass. Tests use no network and no real timers.
A change may not make any metric in `metrics.json` worse.

## Open a pull request

- One issue, one branch, one pull request into `main`. Its description says `Closes #<number>`.
- Documentation changes go in the same pull request as the code they describe.
- Fill in every section of the pull request template.
- Every check must pass.

### Change scope

The pull request says, in exactly one line, how big the change is for users:

- `change_scope: revision`: a fix, or a change users do not notice.
- `change_scope: minor`: a new feature that keeps existing code working.
- `change_scope: major`: a change that can break existing code. A major release needs the maintainer's
  approval on that pull request.

### Change log

The change log section lists what a user of the packages would notice, one entry per line. A change with nothing
for users has one entry that starts with `Internal:`. The change log of each release is written from these entries.

## How a change is merged

Anyone may open a pull request and review one. A pull request is merged only after an organization admin approves
its current head commit; a push after the approval needs a new approval. Passing checks alone never merge anything.
