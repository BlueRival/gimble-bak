# @gimble/freshsales

The Freshsales connector for Gimble. Gimble puts one interface in front of many CRM systems; this package is the only
code that knows the API of Freshsales, the CRM of Freshworks.

## Status

In development and not published. It is built from the vendor's documentation, and will be published once it passes the
connector checks against a Freshsales test account.

## Setup

There is no app to register. Each account is linked with the API key of one of its users.

### 1. Install

```sh
npm install @gimble/server @gimble/freshsales
```

The package is not on npm yet (see Status).

### 2. Find the API key and the bundle alias

From Freshworks: [Authentication](https://developers.freshworks.com/crm/api/#authentication).

1. In Freshsales, click your profile picture and select **Profile Settings**.
2. Open the **API Settings** tab. It shows the API key, and below it the bundle alias, such as `example.myfreshworks.com`.

### 3. Options

No option is required, so `{}` is enough.

| Option           | Required | What it is                                                                                      |
| ---------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `defaultVersion` | no       | The version of the vendor's API for new connections. There is one so far, which is the default. |
| `timeoutMs`      | no       | How long a request may take, in milliseconds. The default is 30,000.                            |

### 4. Link an account

The code of a link is the same for every CRM. The [functions of `@gimble/server`](https://github.com/BlueRival/gimble#functions)
say what `setup`, `connection` and `update` are. [`createApp`](https://github.com/BlueRival/gimble#createapp) does these
steps for you; its return address is `<publicUrl>/callback`.

Setup shows a form with two fields:

```js
import { connect, continueSetup, startSetup } from '@gimble/server';
import { freshsales } from '@gimble/freshsales';

const options = {};
const step = await startSetup({ connector: freshsales, options, returnUrl: 'https://app.example.com/crm/callback' });
// { ok: true, value: { kind: 'form', setup: '...', fields: [...] } }: show the fields to the user

const ready = await continueSetup({
  connector: freshsales,
  options,
  setup,
  input: { bundleAlias: 'example.myfreshworks.com', apiKey: '...' },
});
// { ok: true, value: { kind: 'ready', connection: '...' } }: store `connection` as a secret

const opened = await connect({ connector: freshsales, options, connection, update });
```

### 5. What your customer does

They copy the two values into your form. The link has the rights of the user whose key it is.

To receive changes, an administrator makes workflows by hand: see [Changes](#changes).

## Live test

`npm run test:live -w @gimble/freshsales` runs the connector checks against a real Freshsales account. It is never part of
`npm test` or CI. It reads these environment variables, and stops before any request when a required one is missing:

| Variable                         | What it holds                                                                                                                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GIMBLE_FRESHSALES_BUNDLE_ALIAS` | Required: the bundle alias, such as `example.myfreshworks.com`.                                                                                                                                                     |
| `GIMBLE_FRESHSALES_API_KEY`      | Required: the API key of a user of the test account.                                                                                                                                                                |
| `GIMBLE_LIVE_SEED`               | Optional: the number that picks the test data. Each run logs the seed it used, so a failing run can be repeated.                                                                                                    |
| `GIMBLE_LIVE_PROFILE`            | Optional: `hard` writes names with quotes and accents and empties every field that can be emptied.                                                                                                                  |
| `GIMBLE_LIVE_RECORD`             | Optional: `1` saves every call of the run under `test/fixtures/`, with the key and the address of the account replaced, for `npm test` to replay.                                                                   |
| `GIMBLE_LIVE_ADDRESS`            | Optional: a public https address that forwards to `http://localhost:8766` on your machine, such as that of a tunnel. With it, the run also checks that the CRM reports the records it creates, updates and deletes. |

With `GIMBLE_LIVE_ADDRESS`, the run prints the workflows to make in Freshsales, with the secret of the watch, and goes on
once you open `http://localhost:8766/done`. Delete the workflows afterwards.

The run creates records and deletes them at the end. Use an account that holds nothing else.

## Request limits

The connector paces requests to the limits of the Free and Growth plans: 400 in a minute and 1,000 in an hour for each
account. The Pro plan allows 2,000 in an hour and the Enterprise plan 5,000; pass those in `limitsOverride` to use them.

## Objects

- Users: list only, with their names. A user the API does not list cannot be read.
- Companies (accounts): list, get, create, update, delete, and search by exact name.
  - The industry is the id of a choice, whose name is in the field definitions.
  - The number of employees is a range in Freshsales, so it is in `customFields` and not in `employeeCount`.
- Contacts: the same operations, with search by exact email or name. A last name is required. A contact has one work and
  one mobile number, and one address. Its company is its primary account; its other accounts are kept and not read.
- Leads: none. In Freshsales, a lead is a contact in an early lifecycle stage.
- Deals: list, get, create, update, delete, and search by exact name. An amount and a company are required.
- Pipelines: list and get, read only. A stage that closes a deal is won or lost by the word Won or Lost in its name,
  since the API has nothing else to tell them apart. When a closing stage has neither, reading the pipelines, or a deal
  closed in it, returns `response_invalid`.
- Tasks: list, get, create, update and delete. A subject, a due time, an owner and one link are required.
- Meetings (appointments): the same operations. The owner is the user who made the meeting and cannot be set. Attendees
  are contacts or users, and are set when the meeting is created.
- Notes: create, update and delete. The API cannot read a note, so its link is not returned.
- Tasks, meetings and notes link to one contact, company or deal.
- Every other field, standard or custom, is in `customFields`. The standard ones are read only. The value of a custom
  choice is its text. A lookup can be written when it points to a contact, a company, a deal or a user.
- Lists come 25 records at a time. A listed record that lacks some of its fields is read again on its own, one request
  for each.
- Companies, contacts and deals are listed through the view of all records. The API has no filter by time of change:
  `modifiedSince` reads those three newest first until it meets an older record, and reads all tasks and meetings.
- Deleted records are not listed. A deleted company, contact or deal can be restored in Freshsales.
- Settings: the currency, when the account has only one.

## Changes

Freshsales has no API for webhooks, so `crm.changes.watch` sends nothing and returns `steps`: the workflows that an
administrator makes by hand, two for each object, with the values to enter. Workflows need the Growth plan or a higher one.

- New companies, contacts and deals are reported, and updates of the fields named in the conditions of the workflow.
- Deletes are not reported, and neither are other objects.
- `crm.changes.stop` cannot remove the workflows. The administrator does that.

## Errors

Accounts made before 17 August 2018 answer invalid input with the status for a failure of the server, so this package
returns `unavailable` for it.

## Not yet checked against a Freshsales account

These are inferred from the documentation, or are not stated in it, and wait for the live tests:

- Which view holds all records, and that a page holds 25. For deals it is the view named Recent Deals, which the
  documentation uses to fetch all deals.
- How the contacts of a deal are named in an answer.
- The names of the stages that win and lose a deal, in accounts that changed them.
- That an empty value clears a field.
- That a custom choice is kept as its text, and several choices as one text with semicolons.
- How the email addresses of a contact are changed, and that the accounts sent for a contact replace the ones it has.
- That the end date of an all-day appointment is its last day.
- That the filters for open and completed tasks and appointments together give all of them.
- The names in the answers that list users and currencies.
- Whether the limits count for an account or for a user.
- How a duplicate is reported.
- That a workflow calls the address with its query, and fills in an id as digits.
- Accounts on the older `freshsales.io` addresses. Setup refuses those now.

Home page: https://bluerival.com/oss/gimble/freshsales
