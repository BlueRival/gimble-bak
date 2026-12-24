# @gimble/zoho-crm

The Zoho CRM connector for Gimble. Gimble puts one interface in front of many CRM systems; this package is the only code
that knows Zoho CRM's API.

## Status

In development and not published. It is built from Zoho's API documentation and its official SDK, and will be published
once it passes the connector checks against a Zoho CRM test organization.

## Setup

You need a Zoho account to register your client with.

### 1. Install

```sh
npm install @gimble/server @gimble/zoho-crm
```

The package is not on npm yet (see Status).

### 2. Register a client

From Zoho: [Register your Application](https://www.zoho.com/crm/developer/docs/api/v8/register-client.html) and
[Multi DC Support](https://www.zoho.com/crm/developer/docs/api/v8/multi-dc.html).

1. Open the [API console](https://api-console.zoho.com) and click **GET STARTED**.
2. Choose **Server-based Applications** and click **CREATE NOW**.
3. Enter a client name, the address of your home page, and your return address as the redirect URI. A name can hold `_` and `&`
   but no other special character. Click **CREATE**.
4. Copy the client id and the client secret from the **Client Secret** tab.
5. When customers are in other data centers than yours, turn those on in the **Settings** tab. Zoho gives the client another
   secret in each, unless you choose one secret for all.

There are no scopes to set at Zoho. The connector asks for them at sign-in: `ZohoCRM.modules.ALL`, `ZohoCRM.users.READ`,
`ZohoCRM.org.READ`, `ZohoCRM.settings.ALL`, `ZohoCRM.coql.READ`, `ZohoCRM.notifications.CREATE`,
`ZohoCRM.notifications.DELETE` and `ZohoSearch.securesearch.READ`.

### 3. Options

| Option           | Required | What it is                                                                                      |
| ---------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `clientId`       | yes      | The client id. It is the same in every data center.                                             |
| `clientSecret`   | yes      | The client secret, or an object with one for each data center: `{ us: '...', eu: '...' }`.      |
| `dataCenter`     | no       | Where sign-in starts: `us` (the default), `eu`, `in`, `au`, `jp`, `cn`, `sa` or `ca`.           |
| `defaultVersion` | no       | The version of the vendor's API for new connections. There is one so far, which is the default. |
| `timeoutMs`      | no       | How long a request may take, in milliseconds. The default is 30,000.                            |

Zoho sends a user on to their own data center. Users in China need `dataCenter: 'cn'`.

### 4. Link an account

The code of a link is the same for every CRM. The [functions of `@gimble/server`](https://github.com/BlueRival/gimble#functions)
say what `setup`, `connection` and `update` are. [`createApp`](https://github.com/BlueRival/gimble#createapp) does these
steps for you; its return address is `<publicUrl>/callback`.

```js
import { connect, continueSetup, startSetup } from '@gimble/server';
import { zohoCrm } from '@gimble/zoho-crm';

const options = { clientId: '...', clientSecret: '...' };
const returnUrl = 'https://app.example.com/crm/callback';

const step = await startSetup({ connector: zohoCrm, options, returnUrl });
// { ok: true, value: { kind: 'redirect', setup: '...', url: 'https://...' } }: send the browser to `url`

// At the return address, with the `setup` you kept and the query of the request:
const ready = await continueSetup({ connector: zohoCrm, options, setup, input: Object.fromEntries(url.searchParams) });
// { ok: true, value: { kind: 'ready', connection: '...' } }: store `connection` as a secret

const opened = await connect({ connector: zohoCrm, options, connection, update });
```

### 5. What your customer does

They sign in to Zoho, pick the organization, and approve the scopes. Each sign-in links one organization. Revoking a link
revokes its refresh token.

To receive changes, see [Changes](#changes).

## Live test

`npm run test:live -w @gimble/zoho-crm` runs the connector checks against a real Zoho CRM organization. It is never part of
`npm test` or CI. It reads these environment variables, and stops before any request when a required one is missing:

| Variable                    | What it holds                                                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GIMBLE_ZOHO_CLIENT_ID`     | Required: the client id of your server-based client, in the US data center.                                                                                                                                         |
| `GIMBLE_ZOHO_CLIENT_SECRET` | Required: its client secret.                                                                                                                                                                                        |
| `GIMBLE_LIVE_SEED`          | Optional: the number that picks the test data. Each run logs the seed it used, so a failing run can be repeated.                                                                                                    |
| `GIMBLE_LIVE_PROFILE`       | Optional: `hard` writes names with quotes and accents and empties every field that can be emptied.                                                                                                                  |
| `GIMBLE_LIVE_RECORD`        | Optional: `1` saves every call of the run under `test/fixtures/`, without tokens and with the account replaced, for `npm test` to replay. Read the files before you commit them.                                    |
| `GIMBLE_LIVE_ADDRESS`       | Optional: a public https address that forwards to `http://localhost:8766` on your machine, such as that of a tunnel. With it, the run also checks that the CRM reports the records it creates, updates and deletes. |

The run prints an address. Open it in a browser and sign in to the test account. The browser then returns to
`http://localhost:8765/callback` on your machine, so add that address to the app at the CRM first.

The run creates records and deletes them at the end. Use an account that holds nothing else.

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
