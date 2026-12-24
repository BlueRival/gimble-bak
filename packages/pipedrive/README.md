# @gimble/pipedrive

The Pipedrive connector for Gimble. Gimble puts one interface in front of many CRM systems; this package is the only
code that knows Pipedrive's API.

## Status

In development and not published. It is built from the samples in Pipedrive's API documentation, and will be published
once it passes the connector checks against a Pipedrive test account.

## Live test

`npm run test:live -w @gimble/pipedrive` runs the connector checks against a real Pipedrive account. It is never part of
`npm test` or CI. It reads these environment variables:

| Variable                 | What it holds                                                                                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GIMBLE_PIPEDRIVE_TOKEN` | Required: the personal API token of a user in a Pipedrive sandbox. Without it the run stops before sending any request.                                                                                             |
| `GIMBLE_LIVE_SEED`       | Optional: the number that picks the test data. Each run logs the seed it used, so a failing run can be repeated.                                                                                                    |
| `GIMBLE_LIVE_RECORD`     | Optional: `1` saves every call of the run under `test/fixtures/`, with the token and the account id replaced, for `npm test` to replay.                                                                             |
| `GIMBLE_LIVE_ADDRESS`    | Optional: a public https address that forwards to `http://localhost:8766` on your machine, such as that of a tunnel. With it, the run also checks that the CRM reports the records it creates, updates and deletes. |

The run creates records in the account and deletes them at the end.

## Sign-in

- With your Pipedrive app's `clientId` and `clientSecret`, setup sends the user to Pipedrive to approve the app. The
  app's scopes are set in Pipedrive's Developer Hub, not by the connector. Users need the `users:read` scope.
- Without them, setup asks for a user's personal API token.

Each sign-in links one Pipedrive company. OAuth requests go to the company's own host, which Pipedrive names at
sign-in.

## Request limits

The connector paces requests to the limits of Pipedrive's lowest plan for each sign-in: 80 per 2 seconds with OAuth,
20 per 2 seconds with an API token, and searches to 10 per 2 seconds with either. Higher plans allow more; pass your
plan's limits in `limitsOverride` to use them.

## Objects

- Users: list, get and search by exact email address (active users only), read only. A list holds every user in one page. A user who is not active is an archived user,
  and is listed only when `includeArchived` is set. Pipedrive keeps a user's full name only, so `firstName` and
  `lastName` are not read.
- Companies (Pipedrive organizations): list, get, create, update, delete, and search by exact name. Name, website,
  industry, employee count, owner and address can be read and written; a company has at most one address. Domain,
  description, parent company, emails, phones and annual revenue are not read. Lists of changes take whole seconds,
  oldest first. Search is not case sensitive in Pipedrive; the connector keeps only names that match exactly.
- Contacts (Pipedrive persons): list, get, create, update, delete, and search by exact email, phone or name. First and
  last name, owner, company, emails and phones can be read and written. Title, birthday and postal address are read
  only: Pipedrive takes them only from accounts with contact sync turned on. The full name is read only; a new contact
  needs a first or last name. Email labels `work` and `home` read as `work` and `personal`, phone labels `work` and
  `home` as `work` and `home`, and every other label as `other`; other kinds are written without a label. Only the
  first email and the first phone marked primary are read as primary.
- Leads: list, get, create, update, delete, convert, and search by exact name (the lead's title). A Pipedrive lead holds
  a title, an owner and links to one contact and one company, so a lead's names, emails, phones and title come from its
  contact and its company name from its company. First and last name, owner, company name, emails and phones can be
  written: a create makes the company (when a company name is given), the contact and the lead, in that order, and an
  update changes the linked contact and company, or makes and links them when the lead has none. If a step of a create
  fails, the error lists what was already made. Name, address, conversion state and the ids of the converted records are
  read only; website, source, lead status and conversion time are not read. Custom fields are the custom deal fields.
  With `includeArchived`, the archived leads follow the others in the same list. A list of changes may miss a lead that
  changes while the list is read; read the list again to catch it.
- Deals: list, get, create, update, delete, list deleted, and search by exact name. Name, amount, probability, expected close date,
  lost reason, company, owner, pipeline, stage and one contact can be read and written. Source, outcome, close time and
  archived status are read only. Each pipeline lists a won and a lost stage, `won:<pipeline id>` and
  `lost:<pipeline id>`: moving a deal to one of them closes it as won or lost and keeps its real stage, and moving it
  to a real stage opens it again. While a deal is open its close date is the expected one; once closed it is the day it closed. With
  `includeArchived`, the archived deals follow the others in the same list. Deleted deals are listed for 30 days after
  the delete; each one is listed by id, without the time of the delete.
- Pipelines: list and get, read only, with their stages in order, a stage's probability when the pipeline uses deal
  probability, and the won and lost stages described above. The default pipeline is the first one in Pipedrive's
  order. An account with more than 500 pipelines or more than 500 stages gets `unsupported`. A deleted pipeline and
  its stages are archived and are listed only with `includeArchived`.
- Tasks, calls and meetings (Pipedrive activities of type `call`, `meeting` and every other type, which reads as a
  task): list, get, create, update and delete. Subject, body (the note), owner, links, the task's due time and done
  state, the call's time and length, and the meeting's start, end, all-day flag, location and attendees can be read
  and written; a task's completion time is read only. An activity links at most one company, one deal and one lead,
  and any number of contacts. Times and lengths are whole minutes. An all-day meeting lasts one day. Lists hold only
  activities of their own kind, so a page may come back with fewer items than asked for.
- Notes: list, get, create, update and delete. The HTML body and the author can be read and written. A note links at
  most one contact, one company, one deal and one lead, set when it is created. A list of changes may miss a note that
  changes while the list is read; read the list again to catch it.
- Custom fields: the version 2 field lists. Standard fields that back no unified field, such as LinkedIn, can be read
  as custom fields but not written. Address, time and range fields are not converted. Fields are read 500 at a time,
  so an object may have any number of them.
- Settings: the default currency and time zone are those of the user who signed in.

## Changes

`crm.changes.watch` makes webhooks in the customer's Pipedrive account, named `gimble`, and `crm.changes.stop` deletes
them. They report users, companies, contacts, deals, leads, pipelines, tasks, calls, meetings and notes that are
created, updated or deleted, and companies, contacts and deals that are merged.

- An app needs a scope that lets it manage webhooks.
- Pipedrive reports only the records that the signed-in user may see. Sign in as an admin to get them all.
- A user can have at most 40 webhooks. A watch on every object uses 9.
- Pipedrive waits 10 seconds for an answer. It deletes a webhook after 3 days without a successful one: start a new
  watch when changes stop arriving.

## Not yet checked against a Pipedrive account

These are taken from the documentation and wait for the live tests:

- The shape in which each type of custom field value is returned.
- The currency of annual revenue, which is why it is not read.
- The field codes of the standard organization and person fields in the field lists.
- The email and phone labels Pipedrive takes besides `work` and `home`.
- Whether deleting a deal changes its update time, which would let a list of deleted deals start at a time.
- Whether a person's title, birthday and postal address can be written on accounts with contact sync.
- Whether deleted pipelines and stages are listed, and so read as archived.
- The field codes of the standard activity fields, and whether an activity note is HTML.
- The attendee statuses besides `accepted` and `noreply`, and which of them a write takes.
- That activity due times are in UTC, which the documentation states for version 1 only.
- How many notes one page can hold, whether a note's links can be removed, whether a deleted note can be restored,
  and whether notes can have custom fields.
- How lead custom field values are returned (taken to be the same as for deals), how many leads one page can hold,
  whether a deleted lead can be restored, and whether converting a lead changes its update time.
- Which scope managing webhooks needs, and what Pipedrive sends when a record is restored or a lead is converted.
- Whether the deal made from a lead takes the lead's title, owner, contact and company, and how long a conversion
  takes.

Home page: https://bluerival.com/oss/gimble/pipedrive
