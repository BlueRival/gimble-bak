# Procedures

How Gimble is developed and maintained, step by step. The rules these steps follow are in `AGENTS.md`; the design
they build is in the other files of `.agents/`.

Every procedure starts and ends the same way:

- Start: an open GitHub issue in this repository, with its type (Bug, Feature or Task), what is wrong or wanted,
  and what done looks like. Take one, or open one. Work one issue at a time.
- End: one pull request from its own branch into `main`, filled in from `.github/PULL_REQUEST_TEMPLATE.md`,
  with `Closes #<issue>`, green checks, and no metric moved the wrong way without the owner's approval.

## 1. Add a feature

1. Read the spec files the manifest in `AGENTS.md` names for the work. The spec is the design.
2. If the spec does not settle something the feature needs (a new public type, a field in the unified model, an
   error code, a contract change, text a user reads), stop. Write the question on the issue with a recommendation
   and the evidence, and wait for the owner's answer. The answer goes into the spec first, then into code.
3. If the feature calls a vendor's API, read the vendor's own documentation for every specific first. Record each
   fact with its source URL in `.agents/vendors/<vendor>.md`. A specific the documentation does not state is settled
   by a live test against a sandbox before the feature counts as done.
4. Branch from `main`. For each small step: write the test, see it fail, make it pass, commit. Unit tests first,
   then contract tests, then the testkit's generic client where the connector contract is involved.
5. Change the documentation the feature affects in the same pull request: `README.md`, the package READMEs,
   `.agents/`, and `site/` when the website text changes.
6. Run `npm run lint`, `npm test`, `npm run check:package` and `npm run metrics`.
7. Open the pull request. The change log lists what a user will notice. Change scope: `minor`, or `major` when
   existing code can break.

## 2. Fix a bug

1. Reproduce it. Put the steps, the versions and what happened against what was expected on the issue.
2. Find the first wrong decision that caused it, not only the line that fails. Fix that decision, on the side of
   the core/connector boundary that owns it. Drop any workaround the earlier wrong decision made necessary.
3. Write a test that fails because of the bug, at the lowest layer that shows it. See it fail.
4. Make it pass. Commit the test and the fix together.
5. If the bug came from a vendor behaving differently from its documentation, record the observed behavior and
   how it was observed in `.agents/vendors/<vendor>.md`.
6. Run the checks of step 6 of "Add a feature" and open the pull request. Change scope: `revision`. The change log
   says what a user saw go wrong and that it is fixed.

## 3. Add or drop a Node.js line

Gimble is a published library, so it supports every Node.js line that the Node.js project still maintains
(https://github.com/nodejs/Release), from one code base:

- `engines.node` in every published `package.json` names the oldest maintained line.
- CI tests every maintained line.
- Development uses the newest line: `.nvmrc` names it.
- Exception: when Node.js makes a breaking change to an API Gimble uses, Gimble keeps at most one line from before
  the change, and drops it as soon as the two newest lines both have the API after the change.

To add a line, when Node.js releases it:

1. Add it to the CI matrix. Fix what fails, in code that runs on every supported line.
2. When it becomes the newest line, set `.nvmrc` to it and move `@types/node` to its major version.
3. Change scope: `minor`. Change log: "Supports Node.js <line>."

To drop a line, when it reaches its end of life:

1. Remove it from the CI matrix.
2. Raise `engines.node` in every published `package.json` to the next oldest maintained line.
3. Remove code that existed only for that line.
4. Change scope: `major`, because installs on that line stop working. Change log: "Drops Node.js <line>, which
   reached its end of life on <date>."

## 4. Release

Every merge into `main` is a release (`.agents/build-and-test.md`, section 9). Nobody raises a version by hand.

1. Open the pull request with its change scope and change log filled in. The check `Pull request description`
   shows the version a merge now would get.
2. An admin approves the head commit. For a pull request an admin opened, which GitHub does not let its author
   approve, the admin runs the queue by hand: `gh workflow run release-queue.yml -f pull_request=<number>`.
   A push after the approval needs a new approval.
3. The queue adds the version commit, waits for the required checks and merges. The merge is tagged and the
   `Release` workflow publishes it.
4. Check the result:
   - `npm view gimble@<version> version` prints the version. npm can take a few minutes to show it.
   - `npm pack gimble@<version>`, then `gh attestation verify gimble-<version>.tgz --repo BlueRival/gimble`
     passes and names `.github/workflows/release.yml` as the signer.
   - The GitHub release `v<version>` lists the change log entries.
5. A release whose run failed is run again by hand for its tag: `gh workflow run release.yml -f tag=v<version>`.
