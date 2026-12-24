# @gimble/hubspot

The HubSpot connector for Gimble. Gimble puts one interface in front of many CRM systems; this package is the only
code that knows HubSpot's API.

## Status

In development and not published. It will be published once it passes the connector checks against a HubSpot test
account.

## Setup

There are two ways to link HubSpot accounts:

- A service key links your own account. There is no app to make. It cannot receive changes.
- An app with OAuth links your customers' accounts, and receives changes.

### 1. Install

```sh
npm install @gimble/server @gimble/hubspot
```

The package is not on npm yet (see Status).

### 2a. Make a service key, for your own account

From HubSpot: [Make API requests using a service key](https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/account-service-keys).
You need to be a super admin, or have the permission "Developer tools access".

1. Open **Development**, then **Keys**, then **Service keys**, and click **Create service key**.
2. Enter a name, click **Add new scope**, select the scopes below except `oauth`, and click **Update**.
3. Click **Create** and confirm. Copy the key.

### 2b. Make an app, for your customers' accounts

From HubSpot: [Create a new app using the CLI](https://developers.hubspot.com/docs/apps/developer-platform/build-apps/create-an-app) and
[App configuration](https://developers.hubspot.com/docs/apps/developer-platform/build-apps/app-configuration).

1. Install the HubSpot CLI, sign in with `hs account auth`, and run `hs project create`. Choose **App** and **OAuth**.
2. Choose the distribution. `private` installs in the accounts that you put on a list. `marketplace` is for an app that you
   will list on the HubSpot Marketplace.
3. In `app-hsmeta.json`, set the return address and the scopes. The address must use https, except on `http://localhost`:

```json
"auth": {
  "type": "oauth",
  "redirectUrls": ["https://app.example.com/crm/callback"],
  "requiredScopes": [
    "oauth",
    "crm.objects.companies.read",
    "crm.objects.companies.write",
    "crm.objects.owners.read",
    "sales-email-read"
  ]
}
```

4. Run `hs project upload`, then `hs project open`. Click the name of the app, then the **Auth** tab, and copy the client id
   and the client secret.

### Scopes

The connector asks for these by default:

- `oauth`: the account's details.
- `crm.objects.companies.read` and `crm.objects.companies.write`: companies, contacts, leads, deals,
  pipelines, notes, tasks, calls and meetings, and the links between them.
- `crm.objects.owners.read`: users. HubSpot has no way to write owners. To change who owns a record, write its `ownerId`.
- `sales-email-read`: emails. HubSpot refuses the fields and the list of emails without it, and `capabilities()` then has no
  emails.

If your app has other scopes, pass the same list in the connector's `scopes` option.

### 3. Options

| Option           | Required    | What it is                                                                                      |
| ---------------- | ----------- | ----------------------------------------------------------------------------------------------- |
| `clientId`       | with an app | The client id of the app. Leave it out to link with a service key.                              |
| `clientSecret`   | with an app | The client secret of the app. It also checks the changes HubSpot sends.                         |
| `scopes`         | no          | The scopes to ask for, when they differ from the list above.                                    |
| `defaultVersion` | no          | The version of the vendor's API for new connections. There is one so far, which is the default. |
| `timeoutMs`      | no          | How long a request may take, in milliseconds. The default is 30,000.                            |

### 4. Link an account

The code of a link is the same for every CRM. The [functions of `@gimble/server`](https://github.com/BlueRival/gimble#functions)
say what `setup`, `connection` and `update` are. [`createApp`](https://github.com/BlueRival/gimble#createapp) does these
steps for you; its return address is `<publicUrl>/callback`.

With an app:

```js
import { connect, continueSetup, startSetup } from '@gimble/server';
import { hubspot } from '@gimble/hubspot';

const options = { clientId: '...', clientSecret: '...' };
const returnUrl = 'https://app.example.com/crm/callback';

const step = await startSetup({ connector: hubspot, options, returnUrl });
// { ok: true, value: { kind: 'redirect', setup: '...', url: 'https://...' } }: send the browser to `url`

// At the return address, with the `setup` you kept and the query of the request:
const ready = await continueSetup({ connector: hubspot, options, setup, input: Object.fromEntries(url.searchParams) });
// { ok: true, value: { kind: 'ready', connection: '...' } }: store `connection` as a secret

const opened = await connect({ connector: hubspot, options, connection, update });
```

With a service key, setup shows a form with one field:

```js
import { connect, continueSetup, startSetup } from '@gimble/server';
import { hubspot } from '@gimble/hubspot';

const options = {};
const step = await startSetup({ connector: hubspot, options, returnUrl: 'https://app.example.com/crm/callback' });
// { ok: true, value: { kind: 'form', setup: '...', fields: [...] } }: show the fields to the user

const ready = await continueSetup({ connector: hubspot, options, setup, input: { accessToken: '...' } });
// { ok: true, value: { kind: 'ready', connection: '...' } }: store `connection` as a secret

const opened = await connect({ connector: hubspot, options, connection, update });
```

### 5. What your customer does

With an app, they sign in to HubSpot, choose the account, and approve the scopes. Each sign-in links one account.

To receive changes, see [Changes](#changes).

## Live test

`npm run test:live -w @gimble/hubspot` runs the connector checks against a real HubSpot account. It is never part of
`npm test` or CI. It reads these environment variables:

| Variable               | What it holds                                                                                                                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GIMBLE_HUBSPOT_TOKEN` | Required: a service key of a HubSpot test account, or the access token of a private app, with the scopes listed under Scopes. Without it the run stops before sending any request. |
| `GIMBLE_LIVE_SEED`     | Optional: the number that picks the test data. Each run logs the seed it used, so a failing run can be repeated.                                                                   |
| `GIMBLE_LIVE_PROFILE`  | Optional: `hard` writes names with quotes and accents and empties every field that can be emptied.                                                                                 |
| `GIMBLE_LIVE_RECORD`   | Optional: `1` saves every call of the run under `test/fixtures/`, with the token and the account id replaced, for `npm test` to replay.                                            |

The run creates records in the account and deletes them at the end.

## Request limits

The connector paces requests to the limits of a HubSpot marketplace app: 110 requests per 10 seconds for each
connected account, and 5 per second for searches. A service key and a private app have lower limits, which depend on the account's plan. When you connect with
one of them, pass the limits of that plan in `limitsOverride`.

## Objects

- Companies and contacts: list, list by time of change, list deleted, get, create, update, delete and search.
- Users: list, get and search by email address, read only. They are HubSpot's owners. Deactivated owners are archived
  users. Queues are left out, so a page can hold fewer users than asked for.
- A company, contact, note, task, call, meeting or email owned by a queue has no `ownerId`. Its queue is in the
  read-only custom field `owner_queue`, whose options are the account's queues.
- Notes: list, list by time of change, list deleted, get, create, update and delete. A note links to contacts,
  companies, deals and leads. Writing `links` in an update makes them exactly the ones given. It is placed on the timeline at the time it is created. Some
  HubSpot plans have no leads: there `capabilities()` allows no links to leads (`maxLinks.lead` is 0), and links to
  leads are left out of what is read.
- Tasks: the same operations as notes, with the same links. A task's `due` is a moment (`kind: 'instant'`), and is
  required on create; a due date without a time is refused. `taskStatus` is HubSpot's task status, and `done` is true
  when it is `COMPLETED`. The time a task was completed is not read.
- Calls: the same operations as notes, with the same links. A call's `at` is required on create and is the time it
  took place. `phone` is the other party's number: the number called on an outbound call, the calling number on an
  inbound one. A create that gives `phone` also gives `direction`, and an update with only one of them
  reads the call for the other. `phone` cannot be cleared. `durationSeconds` is
  rounded to whole seconds. `outcome` is the key of one of the account's call outcomes, listed in the options of the
  `outcome` field.
- Meetings: the same operations as notes, with the same links, but not list deleted: HubSpot does not list deleted
  meetings. `subject`, `ownerId`, `startAt` and `endAt` are
  required on create and cannot be cleared. HubSpot keeps no attendees and no all-day flag: a meeting reads with
  `allDay` false and no attendees, and a write may give them only as `false` and an empty list. A meeting with no end
  time reads as ending when it starts. HubSpot's meeting outcome is the custom field `hs_meeting_outcome`.
- Emails: the same operations as notes. An email links to contacts, companies and deals, not to leads. An email's `at` is required on create. `direction` is
  `outbound` for an email sent or logged from HubSpot and `inbound` for a reply; a forwarded email has no direction.
  `from`, `to` and `cc` are written once, when the email is created, as the email's headers. `from` is read back;
  `to` and `cc` are not, and HubSpot's recipient text is the read-only custom field `hs_email_to_email`. The send
  status is the custom field `hs_email_status`.
- Leads: list, list by time of change, list deleted, get, create, update, delete and search by name. A lead's names,
  job title, email address, phone numbers and address are those of its primary contact, and follow the contact rules.
  Create makes the contact, then the lead named after it; if the lead is refused, the error's `partial` names the
  contact that was made. `leadStatus` is HubSpot's lead label. A lead's owner and conversion are not read yet, and
  `converted` reads as false.
- Deals: list, list by time of change, list deleted, get, create, update, delete and search by name. `companyId` is the
  deal's primary company and `contactIds` are all its contacts; writing
  `contactIds` in an update makes them exactly the ones given. HubSpot keeps the
  close date as a moment: `closeDate` is its day in the time zone of the account, and a write sends noon of the day.
  `outcome` comes from the probability of the deal's stage: 100% is won and 0% is lost. `closedAt` is the close date of
  a deal that is won or lost. A new deal without a stage goes to the first open stage of its pipeline. In an account
  with several currencies, an amount whose currency is not known is read without one.
- An update reads the record afterwards, because HubSpot answers with the changed fields only.
- A custom field that is a list without options, such as `hs_all_contact_vids`, has the type `unsupported`.
- A deal's probability, lost reason and source are not read into the unified fields yet. HubSpot's own fields for them
  are among the custom fields.
- Pipelines: list and get, read only, for deals.
- Company search: by name or domain. Contact search: by email address. Lead and deal search: by name.
- A contact has one email address, up to three phone numbers (work, mobile and fax, one each) and one address.
  A contact's company is its primary company. Changing the company of a contact or a deal moves the primary mark: the
  company it had stays linked in HubSpot, without the mark. An update that changes links takes several calls. When one
  fails, part of the change can be done; sending the same update again finishes it. A contact's birthday is not read yet.

## Changes

HubSpot sends the changes of every connected account to one address of your app. Set it up once, in the webhook settings
of the app: enter the address your application passes to `watch`, and subscribe to the events you want. The connector
reads creation, deletion, privacy deletion, restore, merge, property change and association change, for companies,
contacts, leads, tasks, calls, meetings, notes and emails.

- `crm.changes.watch` sends nothing to HubSpot, so its `objectTypes` do not limit what arrives. Your subscriptions do.
- Every request is checked with the app's `clientSecret`. Without it the connector reports no changes.
- Pass `receiveChanges` the public address that HubSpot called, because it is a part of the signature.
- A request that takes more than 5 minutes to arrive is refused.
- Events for leads, tasks, calls, meetings, notes and emails exist only in HubSpot's newer format (`object.creation` and
  the like), which HubSpot calls a beta. For companies and contacts both formats are read.

Not yet checked against a HubSpot account: the name of the field that holds the type of an event, which HubSpot's
documentation gives in two ways. Both are read.

## Changes since a time

`list` with `modifiedSince` uses HubSpot's search, which lags a little behind writes. A record changed just before a
list runs can be missing from it. When you sync in windows, start each window a few minutes before the end of the last
one, and upsert by id: a record can come more than once.

Home page: https://bluerival.com/oss/gimble/hubspot
