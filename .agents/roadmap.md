# Roadmap

Milestones run in order. Each ends with working, tested software, a report to the owner (what was done, what was
decided inside the design, open questions, metrics before and after), and the owner's review before the next one
starts. A milestone with an unsettled specific is reported as partly done, naming it.

Exception for connectors (M5 to M10): while a milestone waits for a vendor sandbox, the next connector milestone may
start. Its connector is built and released against sample responses from the vendor's docs. A specific the docs state
(in a schema, an example or the text) is built from the docs, and the live suite confirms it. A specific the docs do
not state stays out until a sandbox call settles it. Each milestone stays open until its own "done when" is met, the
live suite included.

## M0. Scaffold

- Do: root `package.json` with workspaces, `tsconfig.base.json`, oxlint config with the rules in
  `build-and-test.md` section 5 (including `gimble/no-recursion` with its own tests), vitest config, empty
  `gimble` exporting one trivial function, the dual build, `scripts/` for the CommonJS package marker and ASCII
  check, `examples/` consumer smoke tests, `metrics.json` and `npm run metrics`, CI workflow file.
- Done when: `npm run lint`, `npm run build`, `npm test`, `npm run check:package` and `npm run metrics` pass; the three
  example projects import the trivial function; the recursion rule flags a recursive fixture and passes a loop.
- Needs first: owner approval of the dev dependencies by name.

## M1. Unified model

- Do: every schema in `unified-model.md`, `Result`, error helpers.
- Done when: unit tests cover each refine (calendar dates, first or last name, one primary per list, decimal format),
  every `CustomFieldValue` variant round trips through JSON, and the inferred types compile in a type test file.

## M2. Fields

- Do: `fields/`: checking values against definitions on read and on write, the search normalizers.
- Done when: the required field cases in `build-and-test.md` section 6 pass, except the cache cases (M3).

## M3. Core runtime

- Do: HTTP client with the host check, classification and retries, limiter with quota readings, clock, ids, logger,
  saved connections and setups, refresh coordination, API key grants, connector options, the setup loop, the `Crm`
  factory with input and output validation, field definition cache, pagination, connector versions, `inspect` and
  `change`, hooks.
- Done when: the required refresh coordination, field cache and host check cases pass; retries and limiter are proven
  on the fake clock; the setup and handle cases pass.

## M4. Testkit and fake connector

- Do: mock fetch, fake clock, fixture loader, `runConnectorContract` with the connector checks, a fake connector (in
  testkit's tests) that uses every part of the contract, both grant kinds, two versions, and every custom field type;
  the generic client; the test data generator and `runLiveSuite` (`connector-contract.md` section 10).
- Done when: the fake connector passes the contract suite, and a deliberately broken copy fails each of the eleven
  suite checks. Two fake connectors with different features run the generic client unchanged. Every generated
  record passes the unified write schema and its field definitions for 1000 seeds, and one seed always gives the same
  values.

## M5. HubSpot connector

- Do: everything in `connectors.md` for HubSpot.
- Done when: the contract suite passes with doc-sample fixtures; `runLiveSuite` against a developer test account passes
  for every declared operation, including a custom field of every type the vendor has; unsettled items are settled and
  recorded in `connectors.md`.
- Needs first: a HubSpot developer account, app and test account (owner).

## M6. Salesforce connector

- Same shape as M5 for Salesforce. Needs a Salesforce Developer Edition org and a connected or external client app
  (owner).

## M7. Pipedrive connector

- Same shape for Pipedrive. Needs a Pipedrive developer sandbox and app (owner).

## M8. Zoho CRM connector

- Same shape for Zoho CRM. Needs a Zoho API console client and a Zoho CRM Developer Edition organization (owner).

## M9. Dynamics 365 Sales connector

- Same shape for Dynamics 365 Sales. Needs a Dynamics 365 Sales trial and a Microsoft Entra app registration
  (owner). A developer environment does not work: Dynamics 365 apps cannot be installed in one.

## M10. Freshsales connector

- Same shape for Freshsales. Needs a Freshsales trial account (owner). Settle the Unsettled list of
  `connectors.md` section 6 with real calls first, and record each answer there before the code depends on it.

## M11. Webhooks

- Do: `crm.changes` and `receiveChanges` (`architecture.md` section 9; owner review), then a `ChangesHandler` for each
  connector (`connector-contract.md` section 11). Pipedrive, HubSpot, Zoho CRM and Freshsales have theirs.

## M12. Release 0.1.0

- Do: READMEs, generated capability table, publish of 0.1.0 (owner). The release queue (`.agents/build-and-test.md`, section 9) makes the release.
- Done when: the owner has published, and a fresh project installs and runs each example from npm.

## Later, each designed in the spec before code

Products, price books and deal line items; custom objects; files and attachments; many to many contact and company
links; bulk export APIs for large first syncs; teams and queues; client credentials and JWT bearer grants; delete
feeds that work from a change token instead of a time (Dynamics 365 change tracking); finding a user's environments
through a discovery service; sovereign clouds; a shared limiter example; more connectors (candidates are listed in
`connectors.md`).
