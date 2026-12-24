# @gimble/zoho-crm

The Zoho CRM connector for Gimble. Gimble puts one interface in front of many CRM systems; this package is the only code
that knows Zoho CRM's API.

## Status

In development and not published. It is built from Zoho's API documentation and its official SDK, and will be published
once it passes the connector checks against a Zoho CRM test organization.

## Live test

`npm run test:live -w @gimble/zoho-crm` runs the connector checks against a real Zoho CRM organization. It is never part of
`npm test` or CI. It reads these environment variables, and stops before any request when a required one is missing:

| Variable                    | What it holds                                                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GIMBLE_ZOHO_CLIENT_ID`     | Required: the client id of your server-based client, in the US data center.                                                                                                                                         |
| `GIMBLE_ZOHO_CLIENT_SECRET` | Required: its client secret.                                                                                                                                                                                        |
| `GIMBLE_LIVE_SEED`          | Optional: the number that picks the test data. Each run logs the seed it used, so a failing run can be repeated.                                                                                                    |
| `GIMBLE_LIVE_RECORD`        | Optional: `1` saves every call of the run under `test/fixtures/`, without tokens and with the account replaced, for `npm test` to replay. Read the files before you commit them.                                    |
| `GIMBLE_LIVE_ADDRESS`       | Optional: a public https address that forwards to `http://localhost:8766` on your machine, such as that of a tunnel. With it, the run also checks that the CRM reports the records it creates, updates and deletes. |

The run prints an address. Open it in a browser and sign in to the test account. The browser then returns to
`http://localhost:8765/callback` on your machine, so add that address to the app at the CRM first.

The run creates records and deletes them at the end. Use an account that holds nothing else.

## Sign-in

- Register a server-based client in Zoho's API console and pass its `clientId` and `clientSecret`. Setup sends the user
  to Zoho to approve it and to pick the organization. Each sign-in links one organization.
- Zoho runs eight separate data centers: `us`, `eu`, `in`, `au`, `jp`, `cn`, `sa` and `ca`. Sign-in starts at
  `dataCenter`, which is `us` unless you pass another, and Zoho sends the user on to their own.
- Zoho gives a client another secret in each data center unless you choose one secret for all. So `clientSecret` is one
  secret, or an object with one for each data center whose users may sign in, such as `{ us: '...', eu: '...' }`.
- Revoking a link revokes its refresh token.

## Request limits

The connector paces requests to the limit of Zoho's Free edition, 5 at a time for an organization, and to 10 at a time
for lists, searches and lead conversions. Other editions allow 10 to 25 at a time; pass your edition's limit in
`limitsOverride` to use it. Zoho also counts credits per day, which the connector does not pace.

## Objects

- Users: list, get and search by exact email address (active users only), read only. A user who is not active is an archived user, and is listed only when
  `includeArchived` is set.
- Companies (accounts): list, get, create, update, delete, list deleted, and search by exact name or by domain.
- Contacts: the same operations, with search by exact email or phone. A last name is required. A contact holds two email
  addresses and one phone number of each kind.
- Leads: the same as contacts, and convert. A conversion always has a company, new or existing, so one without a company
  gets `unsupported`. A deal made by a conversion needs a close date; without a stage it starts in the first open stage.
- Deals: list, get, create, update, delete, list deleted, and search by exact name. A deal links to one contact. Its outcome follows
  from its stage.
- Pipelines: list and get, read only, with their stages. An account without pipelines has one pipeline of all its stages.
  A pipeline of a layout that is not in use is archived.
- Tasks, calls and meetings (Zoho's events): list, get, create, update, delete and list deleted. Each links to at most one
  contact, and to at most one company, deal or lead; a meeting does not link to a lead. A task that is done has the
  status Completed. A task's due date has no time. The length of a call is written in whole minutes. The direction of a
  call cannot change. Adding attendees to a meeting sends no invitations.
- Notes: list, get, create, update and delete. Zoho lets only administrators list notes. A note belongs to one record,
  which cannot change. Notes cannot be listed by when they changed.
- Every other field, standard or custom, is in `customFields`.
- Deleted records are listed for 60 days.
- Settings: the home currency and time zone of the organization. An amount in another currency can be written only in an
  organization with several currencies.

## Changes

`crm.changes.watch` opens a Zoho notification channel, and `crm.changes.stop` closes it. It reports users, companies,
contacts, leads, deals, tasks, calls and meetings that are created, updated or deleted. Notes and pipelines are not
reported.

- A channel lasts a week at most. Start a watch that `replaces` it before its `endsAt`.
- Zoho does not say when a record changed, so a change has no `at`.
- A user who signed in before the connector asked for the notification scopes must sign in again.

## Not yet checked against a Zoho CRM organization

These are taken from the documentation, or are not stated in it, and wait for the live tests:

- The unit of a call's length. The API documentation says hours and minutes, and the help pages for users say minutes and
  seconds. The connector writes hours and minutes, and reads the length from the field in seconds.
- The start and end Zoho keeps for an all-day meeting.
- Whether a query may ask for the company, deal and lead of an activity at once.
- Whether a deal is read with the stored or the shown name of its stage. Both are understood.
- Whether a deal can be put in a pipeline of a layout that is not the user's default one.
- The answers a participant can give to a meeting.
- Whether a lead can be converted without a company.
- How Zoho marks merged records.
- Whether a refresh ever gives a new refresh token.
- How the answer to a used-up daily limit differs from the one to too many requests at a time.
- Whether a deleted note can be restored.
- The names of the operations in a notification, whether changes of users are reported, and how a restored or merged
  record is reported.
- Whether closing a notification channel that has expired is an error.

Home page: https://bluerival.com/oss/gimble/zoho-crm
