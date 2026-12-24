# Change log

## 0.0.130 - 2026-12-24

- Changed: a recorded live run keeps no tokens, users, email addresses or account addresses, and can sign in through the browser.

## 0.0.129 - 2026-12-24

- Internal: the Salesforce README names only login hosts that the connector accepts.

## 0.0.128 - 2026-12-24

- Added: `browserSignIn` in the testkit, and `signIn` on `runLive`, for connectors that sign in at the CRM's own page.

## 0.0.127 - 2026-12-24

- Internal: the HubSpot connector's setup and README name service keys.

## 0.0.126 - 2026-12-24

- Fixed: the contract suite no longer fails a connector whose first page of a list needs an extra request.

## 0.0.125 - 2026-12-24

- Internal: add the Freshsales connector, which is not published yet.

## 0.0.124 - 2026-12-24

- Internal: add the Dynamics 365 Sales connector, which is not published yet.

## 0.0.123 - 2026-12-24

- Internal: a Zoho CRM connector is in development, and is not published yet.

## 0.0.122 - 2026-12-24

- Added: the package `@gimble/server`, which holds the code. Import from it. `gimble` passes on the same functions and keeps working.

## 0.0.121 - 2026-12-24

- Internal: the repository metrics no longer name the retired Best Practices level.

## 0.0.120 - 2026-12-24

- Internal: an outage of the Scorecard service no longer fails the Scorecard workflow.

## 0.0.119 - 2026-12-24

- The README and the project page no longer show the npm version and license badges.

## 0.0.118 - 2026-12-23

- Internal: a type test no longer has a line that CodeQL reports.

## 0.0.117 - 2026-12-23

- Added: `gimble/testkit`, the mocks and the contract checks for writing and testing a connector.

## 0.0.116 - 2026-12-23

- Internal: the release queue takes its scripts from the same commit as its workflow.

## 0.0.115 - 2026-12-22

- Internal: `@gimble/testkit` has a README.

## 0.0.114 - 2026-12-22

- The features of a connector are typed per object: TypeScript refuses a missing or misspelled unified field.

## 0.0.113 - 2026-12-22

- A connector's manifest no longer accepts the sign-in types `client_credentials` and `jwt_bearer`, which setup could not run.

## 0.0.112 - 2026-12-22

- Internal: built with TypeScript 7 and linted with oxlint.

## 0.0.111 - 2026-12-22

- Internal: the Salesforce email spec matches the connector.

## 0.0.110 - 2026-12-22

- The project's page on bluerival.com shows the README's badges.

## 0.0.109 - 2026-12-22

- Internal: the site check covers more of the website's page rules.

## 0.0.108 - 2026-12-21

- Internal: SonarQube Cloud analyzes each package's code and tests.

## 0.0.107 - 2026-12-21

- Internal: Socket scans the dependency changes of every pull request.

## 0.0.106 - 2026-12-21

- The package pages on bluerival.com are published: their paragraphs now fit the website's limit.

## 0.0.105 - 2026-12-21

- Each @gimble package has a page on bluerival.com that says what it does and where it stands.

## 0.0.104 - 2026-12-21

- Salesforce: update the custom fields of a logged email.

## 0.0.103 - 2026-12-21

- Fixed: an update of custom fields alone that `capabilities()` lists is no longer refused as unsupported.

## 0.0.102 - 2026-12-21

- Core lists `update` for an object whose only fields writable by an update are custom fields.

## 0.0.101 - 2026-12-21

- Salesforce: list deleted companies, contacts, leads, deals, tasks, calls, meetings, notes and emails of the last

## 0.0.100 - 2026-12-21

- Salesforce: emails, from `EmailMessage`: list, get, log and delete.

## 0.0.99 - 2026-12-21

- Salesforce: notes can be listed, read, created, updated and deleted.

## 0.0.98 - 2026-12-21

- Salesforce: a field that a create can set but an update cannot is no longer marked read-only in its field

## 0.0.97 - 2026-12-21

- Salesforce: meetings (events) can be listed, read, created, updated and deleted. Attendees are not supported yet.

## 0.0.96 - 2026-12-21

- Internal: the release queue runs a required check that failed before its turn again once, instead of dropping a

## 0.0.95 - 2026-12-21

- The README shows the Socket score of the latest release.

## 0.0.94 - 2026-12-21

- The npm page of gimble shows the full README: what it does, install, a quick start and every function.

## 0.0.93 - 2026-12-21

- Salesforce: amounts in another currency of an org with several currencies are written, and set the record's currency.

## 0.0.92 - 2026-12-21

- Salesforce: search companies by exact name or by website domain.

## 0.0.91 - 2026-12-21

- Salesforce: a deal's contacts can be written. The list sets the deal's contact roles, and its first contact becomes primary, in one call that changes everything or nothing.
- Salesforce: a deal's read-only `ContactId` field (the primary contact) now appears in `customFields`.

## 0.0.90 - 2026-12-21

- Connectors can declare a field that is written through another unified field (`writtenThrough`).
- Salesforce: `done` on tasks can be written; it is sent as a status that agrees with it.

## 0.0.89 - 2026-12-21

- Pipedrive: the capabilities of tasks, calls and meetings say that times are kept in whole minutes.

## 0.0.88 - 2026-12-21

- Salesforce: calls can be listed, read, created, updated and deleted.

## 0.0.87 - 2026-12-21

- Capabilities can say that a connection keeps activity times to the whole day or the whole minute; a write with a

## 0.0.86 - 2026-12-21

- Salesforce connector: tasks (list, get, create, update, delete), with links to contacts, leads, companies and deals.

## 0.0.85 - 2026-12-21

- Salesforce: deals (opportunities) can be listed, read, created, updated and deleted.
- Salesforce: pipelines can be listed and read, as one pipeline of every active opportunity stage.

## 0.0.84 - 2026-12-21

- Salesforce: leads (list, get, create, update, delete, custom fields). A lead owned by a queue gives the queue in `customFields.owner_queue`.

## 0.0.83 - 2026-12-21

- Messages returned to the client no longer name the CRM behind the connection.

## 0.0.82 - 2026-12-21

- Salesforce: contacts (list, get, create, update, delete, custom fields).

## 0.0.81 - 2026-12-21

- Salesforce: companies (accounts), field definitions from describe, and custom field values.

## 0.0.80 - 2026-12-21

- New package `@gimble/salesforce` (not published): sign-in by OAuth, tenant settings, and users (list and get, read only).
- The project overview names Salesforce as in development.

## 0.0.79 - 2026-12-21

- Connector packages: `npm run test:live` runs the live suite against a vendor sandbox with a token from an environment variable, and can record scrubbed fixtures.
- `@gimble/testkit`: new `runLive` and `scrubOf`.

## 0.0.78 - 2026-12-21

- Testkit: `runLiveSuite` can save each call of a live run as a call fixture, with `recordingFetch`.

## 0.0.77 - 2026-12-21

- HubSpot connector: leads, with person fields from the lead's primary contact.

## 0.0.76 - 2026-12-21

- Pipedrive: search leads by exact name.

## 0.0.75 - 2026-12-21

- Pipedrive: convert a lead into a deal.

## 0.0.74 - 2026-12-21

- Lead capabilities can say that converting needs a deal.

## 0.0.73 - 2026-12-21

- `pollJob` for connectors that wait on a vendor job.

## 0.0.72 - 2026-12-21

- Pipedrive leads: list, get, create, update and delete.

## 0.0.71 - 2026-12-21

- Testkit: generated call lengths are whole minutes.

## 0.0.70 - 2026-12-21

- Pipedrive: read and write notes.

## 0.0.69 - 2026-12-21

- Pipedrive: tasks, calls and meetings can be listed, read, created, updated and deleted.

## 0.0.68 - 2026-12-21

- Pipedrive: read pipelines and their stages.
- Testkit: answer core's pipeline read during deal writes from the pipeline list fixture.

## 0.0.67 - 2026-12-21

- Field definitions are read in pages. Pipedrive accounts with more than 500 fields on one object can now be read.

## 0.0.66 - 2026-12-21

- Limit rules can apply to OAuth or API-key connections only (`credentialKinds`).
- Pipedrive: API-token connections are paced to 20 requests per 2 seconds by default.

## 0.0.65 - 2026-12-21

- Pipedrive: deleted deals of the last 30 days can be listed.

## 0.0.64 - 2026-12-21

- Pipedrive: deals can be listed (archived ones included on request), read, created, updated and deleted.
- Pipedrive: the deal field list gives deal field definitions and custom fields.

## 0.0.63 - 2026-12-21

- Pipedrive: contacts (persons) can be listed, read, created, updated, deleted, and searched by email, phone or name.
- Pipedrive: the person field list gives contact field definitions and custom fields.

## 0.0.62 - 2026-12-21

- Companies: list (by id, or by update time with whole seconds), get, create, update, delete, and search by exact name. Name, website, industry, employee count, owner and address can be read and written.
- Custom fields of companies come from the version 2 organization field list. An account with more than 500 company fields gets `unsupported`.
- Searches are paced to 10 requests per 2 seconds, apart from the general limit of 80 per 2 seconds per sign-in.
- A time whose date does not exist (such as February 30) is no longer read as a later date.
- The README lists the company fields and the specifics that wait for the live tests.

## 0.0.61 - 2026-12-21

- The roadmap says which vendor specifics a connector may be built on before its sandbox.

## 0.0.60 - 2026-12-21

- New package `@gimble/pipedrive` (not published): sign-in by OAuth or API token, tenant settings, and users (list and get, read only).
- The project overview names Pipedrive as in development.

## 0.0.59 - 2026-12-21

- Internal: the roadmap lets connector milestones run while an earlier one waits for a sandbox.

## 0.0.58 - 2026-12-20

- Internal: the site/ check and the change log check refuse a softened number or date, as bluerival.com does.

## 0.0.57 - 2026-12-20

- HubSpot: read and write logged emails (`email`).

## 0.0.56 - 2026-12-20

- HubSpot connector: meetings, with list, list by time of change, list deleted, get, create, update and delete, and links to contacts, companies and deals.

## 0.0.55 - 2026-12-20

- Core accepts a field the connection cannot write when the write gives it at its empty value, `false` or an empty list.

## 0.0.54 - 2026-12-20

- Added: the HubSpot connector reads and writes calls.

## 0.0.53 - 2026-12-20

- Capabilities: tasks list the kinds of `due` a write may give (`dueKinds`), and core refuses other kinds.
- HubSpot: tasks accept a `due` moment only, and say so in their capabilities.
- Testkit: generated tasks use a kind of `due` the connection accepts.

## 0.0.52 - 2026-12-20

- HubSpot: read and write tasks, with due time, status, priority, owner, custom fields and links to contacts, companies and deals.

## 0.0.51 - 2026-12-20

- Release queue: the label `release` enters a pull request into the queue again; other labels no longer leave failed runs.

## 0.0.50 - 2026-12-20

- HubSpot: a company, contact or note owned by a queue has no `ownerId`; its queue is in the read-only custom field `owner_queue`.

## 0.0.49 - 2026-12-20

- HubSpot: the default OAuth scopes include `crm.objects.owners.read`, so users work on OAuth connections. An app that sets its own scopes passes them in the `scopes` option as before.

## 0.0.48 - 2026-12-20

- HubSpot: notes. List, list by time of change, list deleted, get, create, update and delete. A note links to contacts, companies and deals, set when it is created.
- HubSpot: the search rate limit (5 per second) now paces contact searches and the searches behind `modifiedSince` too.

## 0.0.47 - 2026-12-20

- HubSpot: contacts read `companyId` from their primary company. It is read only.

## 0.0.46 - 2026-12-20

- Testkit: the pages check no longer fails a one page list that a connector reads with more than one request.

## 0.0.45 - 2026-12-20

- Testkit: the repeated cursor part of the pages check works for connectors that send more than one request per page.

## 0.0.44 - 2026-12-20

- HubSpot: list, get and search users by email address. Users are HubSpot owners; deactivated owners are archived users and queues are left out.

## 0.0.43 - 2026-12-20

- HubSpot: contacts can be listed, listed by time of change, listed as deleted, read, created, updated, deleted and searched by email.
- HubSpot: a contact has one email address, up to three phone numbers (work, mobile and fax) and one address. Its company (#127) and birthday are not read yet.
- HubSpot: a company address that has no valid country code is now returned; before, the address was dropped.

## 0.0.42 - 2026-12-20

- `@gimble/hubspot` lists companies deleted since a given time.

## 0.0.41 - 2026-12-20

- `@gimble/hubspot` searches companies by domain or name, and lists companies changed since a given time.

## 0.0.40 - 2026-12-20

- `@gimble/hubspot` (not published yet): sign-in, field definitions, tenant settings and companies.

## 0.0.39 - 2026-12-20

- `@gimble/testkit` exports `contractChecks`, the names of the contract checks in the order of the report.

## 0.0.38 - 2026-12-20

- testkit: a fixture response with status 204, 205 or 304 is sent with no body.

## 0.0.37 - 2026-12-20

- `gimble/connector` exports `parseJson` and `Parsed`, for reading a response body in a connector's classify.

## 0.0.36 - 2026-12-20

- README badges for the security workflow and OpenSSF Scorecard.

## 0.0.35 - 2026-12-20

- `npm run lint` checks formatting with Prettier; `npm run format` applies it.

## 0.0.34 - 2026-12-20

- A pre-commit hook runs lint before each commit; \`npm install\` turns it on.

## 0.0.33 - 2026-12-20

- Property tests for every function that reads input from outside.

## 0.0.32 - 2026-12-20

- npm test checks site/ against the bluerival.com folder format.

## 0.0.31 - 2026-12-20

- CI tests on Linux x64 only: no code depends on the operating system or processor.

## 0.0.30 - 2026-12-20

- AGENTS.md: M4 is listed as done.

## 0.0.29 - 2026-12-20

- CI: the F6 decision on operating systems, processors and browsers is written beside the test matrix.

## 0.0.28 - 2026-12-20

- A version whose `narrow` sends requests is now answered from `<version>/capabilities.json`, and check read fails when `capabilities()` differs from that fixture.

## 0.0.27 - 2026-12-20

- Check client now fails when a field listed in capabilities() is never read or written by a fixture.

## 0.0.26 - 2026-12-20

- `@gimble/testkit` exports `runLiveSuite`, which runs the generic client against a sandbox CRM with generated records and cleans up after itself.
- `gimble/connector` exports `systemClock`.

## 0.0.25 - 2026-12-20

- `@gimble/testkit` exports `generate`, which makes seeded sample records for a connection from its capabilities and field definitions.
- `gimble/connector` exports `optionalFields`.

## 0.0.24 - 2026-12-20

- No change a user of the packages will notice: this changes how the project measures its own test speed.

## 0.0.23 - 2026-12-20

- The connector contract report now has the checks `custom_fields`, `client` and `agreement`.

## 0.0.22 - 2026-12-20

- The connector contract report now has the checks `pages`, `request`, `refresh` and `rate_limit`.

## 0.0.21 - 2026-12-20

- The connector contract report now has the checks `hosts` and `vendor_leak`.

## 0.0.20 - 2026-12-20

- Added: the testkit replays fixtures through `connect` and runs checks 1 (read) and 2 (errors).

## 0.0.19 - 2026-12-20

- `@gimble/testkit` exports `loadFixtures` and `runConnectorContract`, which checks a connector and its fixtures and reports each check.

## 0.0.18 - 2026-12-20

- Field definitions can carry `maxLength` and `decimals`, and a custom field write past either limit returns `validation_failed`.

## 0.0.17 - 2026-12-20

- Each GitHub release carries the signed build provenance of the package, as a Sigstore bundle and as an in-toto statement.

## 0.0.16 - 2026-12-20

- Internal: the release queue reads a pull request again when one read fails, so a network error no longer takes the pull request out of the queue.

## 0.0.15 - 2026-12-20

- Internal: the release script test of a dependency update checks the commit and the change log it writes.

## 0.0.14 - 2026-12-20

- Internal: the repository metrics (open vulnerabilities, Scorecard score, release time) are recorded and ratcheted.

## 0.0.13 - 2026-12-20

- Internal: the ASCII check no longer crashes on a checkout that holds a nested repository.

## 0.0.12 - 2026-12-20

- Internal: type tests now hold wrong uses of the public API that the type check must refuse.

## 0.0.11 - 2026-12-20

- Internal: the repository README says what gimble is and how to install it.

## 0.0.10 - 2026-12-20

- Internal: the bluerival.com page of gimble gets its overview text.

## 0.0.9 - 2026-12-20

- Internal: draft pull requests run CI on Linux only.

## 0.0.8 - 2026-12-20

- Internal: the release scripts start fewer git and npm processes, and their tests take 29% less time (8247 ms to 5894 ms).

## 0.0.7 - 2026-12-20

- The project page at bluerival.com shows gimble as released, with its release history.

## 0.0.6 - 2026-12-20

- Internal: one required check stands for the whole test matrix.

## 0.0.5 - 2026-12-20

- Internal: the release queue no longer drops a pull request when GitHub is slow to show the queue's push.

## 0.0.4 - 2026-12-20

- Internal: the CI time limit comes down by the median of the last 5 runs on main, and is now 3 minutes.

## 0.0.3 - 2026-12-20

- Internal: every merge into main is a release, made by the release queue: version, change log, tag, npm and GitHub release.
