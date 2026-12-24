# @gimble/salesforce

The Salesforce connector for Gimble. Gimble puts one interface in front of many CRM systems; this package is the only
code that knows Salesforce's API.

## Status

In development and not published. It is built from the samples in Salesforce's API documentation, and will be
published once it passes the connector checks against a Salesforce test org.

## Setup

You need a Salesforce org to register your app in, on Professional, Enterprise, Performance, Unlimited or Developer Edition,
and a user with the permission "Create, edit, and delete External Client Apps". A Developer Edition org is free.

### 1. Install

```sh
npm install @gimble/server @gimble/salesforce
```

The package is not on npm yet (see Status).

### 2. Register an external client app

From Salesforce Help:
[Create an External Client App](https://help.salesforce.com/s/articleView?id=xcloud.create_a_local_external_client_app.htm&type=5) and
[Configure the External Client App OAuth Settings](https://help.salesforce.com/s/articleView?id=xcloud.configure_external_client_app_oauth_settings.htm&type=5).

1. In Setup, enter `App Manager` in the Quick Find box and select **App Manager**. Click **New External Client App**.
2. Enter a name, an API name and a contact email address.
3. Choose the **Distribution State**. **Local** works only in the org where you make the app: use it for your own org or for
   tests. **Packaged** is for an app that your customers install in their orgs.
4. Under OAuth Settings, select **Enable OAuth**.
5. Enter your return address as the **callback URL**. It must use https. Several addresses go on separate lines.
6. Select the two scopes that show `api` and `refresh_token` in parentheses.
7. Select **Require Secret for the Web Server Flow** and **Require Proof Key for Code Exchange (PKCE) extension for Supported
   Authorization Flows**. The connector sends both.
8. Save. Then open the app's OAuth settings and copy the consumer key and the consumer secret. Salesforce can ask you to
   prove who you are first.

### 3. Options

| Option           | Required | What it is                                                                                      |
| ---------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `clientId`       | yes      | The consumer key of the app.                                                                    |
| `clientSecret`   | yes      | The consumer secret of the app.                                                                 |
| `loginHost`      | no       | Where users sign in. The default is `login.salesforce.com`.                                     |
| `defaultVersion` | no       | The version of the vendor's API for new connections. There is one so far, which is the default. |
| `timeoutMs`      | no       | How long a request may take, in milliseconds. The default is 30,000.                            |

Pass an org's My Domain host (`<name>.my.salesforce.com`) as `loginHost` when its users sign in there. A sandbox needs its own:
`<name>--<sandbox>.sandbox.my.salesforce.com`. `test.salesforce.com` is not accepted.

### 4. Link an account

The code of a link is the same for every CRM. The [functions of `@gimble/server`](https://github.com/BlueRival/gimble#functions)
say what `setup`, `connection` and `update` are. [`createApp`](https://github.com/BlueRival/gimble#createapp) does these
steps for you; its return address is `<publicUrl>/callback`.

```js
import { connect, continueSetup, startSetup } from '@gimble/server';
import { salesforce } from '@gimble/salesforce';

const options = { clientId: '...', clientSecret: '...' };
const returnUrl = 'https://app.example.com/crm/callback';

const step = await startSetup({ connector: salesforce, options, returnUrl });
// { ok: true, value: { kind: 'redirect', setup: '...', url: 'https://...' } }: send the browser to `url`

// At the return address, with the `setup` you kept and the query of the request:
const ready = await continueSetup({
  connector: salesforce,
  options,
  setup,
  input: Object.fromEntries(url.searchParams),
});
// { ok: true, value: { kind: 'ready', connection: '...' } }: store `connection` as a secret

const opened = await connect({ connector: salesforce, options, connection, update });
```

### 5. What your customer does

They sign in to Salesforce and approve the app. Each sign-in links one org, with the rights of the user who signed in, and
that user needs access to the API. With a packaged app, an admin installs the package in their org first.

### How the sign-in behaves

- Every request goes to the org's own host, which Salesforce names at sign-in.
- Salesforce does not say when an access token expires: it lasts as long as the org's session timeout. When a request
  is refused for the token, the connector gets a new one with the refresh token. Revoking a link revokes the refresh
  token, which ends its access tokens too.

## Live test

`npm run test:live -w @gimble/salesforce` runs the connector checks against a real Salesforce org. It is never part of
`npm test` or CI. It reads these environment variables, and stops before any request when a required one is missing:

| Variable                          | What it holds                                                                                                                                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GIMBLE_SALESFORCE_CLIENT_ID`     | Required: the consumer key of your external client app.                                                                                                                          |
| `GIMBLE_SALESFORCE_CLIENT_SECRET` | Required: the consumer secret of the same app.                                                                                                                                   |
| `GIMBLE_LIVE_SEED`                | Optional: the number that picks the test data. Each run logs the seed it used, so a failing run can be repeated.                                                                 |
| `GIMBLE_LIVE_PROFILE`             | Optional: `hard` writes names with quotes and accents and empties every field that can be emptied.                                                                               |
| `GIMBLE_LIVE_RECORD`              | Optional: `1` saves every call of the run under `test/fixtures/`, without tokens and with the account replaced, for `npm test` to replay. Read the files before you commit them. |

The run prints an address. Open it in a browser and sign in to the test account. The browser then returns to
`http://localhost:8765/callback` on your machine, so add that address to the app at the CRM first.

The run creates records and deletes them at the end. Use an account that holds nothing else.

## Request limits

The connector paces requests to the limits of a Developer Edition org: 15,000 a day and 5 at a time. Other editions
allow more, by edition and licenses; pass your org's limits in `limitsOverride` to use them. A request refused because
a limit is used up reads as `quota_exhausted`.

## Objects

- Users: list, get and search by exact email address (active users only), read only. Name, first and last name, email, status and time zone are read. A user who cannot
  log in (`IsActive` false) is archived, and is listed only when `includeArchived` is set. Lists come in Salesforce's
  page size, up to 2,000 users; `pageSize` is not used. A list of changes uses `SystemModstamp` at whole seconds, and
  Salesforce documents that this time does not change for every field change, so such a list may miss a change.
- Companies (accounts): list, get, create, update and delete. Name, website and domain, industry, description,
  employees, annual revenue, parent company, owner, phone and fax, and the billing and shipping addresses are read
  and written. Every other field of the account, standard or custom, is in `customFields`. Salesforce keeps one work
  number, one fax number, one billing address and one shipping address on an account, so a write with more, or with
  another kind, is refused. A deleted account goes to the Recycle Bin.
  Search finds accounts by exact name, and by domain: the accounts whose website has that domain, with or without
  `www.`, in any case. Search reads the records directly, so a change is found at once.
- Contacts: list, get, create, update and delete. First and last name, title, company (the contact's account), owner,
  birthday, email, phones and the mailing and other addresses are read and written; the full name is read only, and
  a last name is required to create one. Every other field of the contact, standard or custom, is in
  `customFields`. Salesforce keeps one email address, one number of each kind (work, mobile, home, other and fax),
  one mailing address and one other address on a contact, so a write with more, or with another kind, is refused.
  The email address is read with the kind `other`. A deleted contact goes to the Recycle Bin. Search finds
  contacts by exact email address, in any case, but not by phone yet.
- Leads: list, get, create, update and delete. First and last name, title, company name, website, lead source, lead
  status, owner, email, phones and the address are read and written; the full name and whether the lead was converted
  (with the company, contact and deal it became) are read only. A last name and a company name are required to create
  one. A lead owned by a queue has no owner; the queue's id is in the custom field `owner_queue`. Salesforce keeps one
  email address, one work, one mobile and one fax number, and one address on a lead, so a write with more, or with
  another kind, is refused. The email address and the address are read with the kind `other`. The date of a
  conversion is in `customFields`. A deleted lead goes to the Recycle Bin. Search finds leads
  by exact email address. Conversion is not available yet.
- Deals: list, get, create, update and delete, from opportunities. Name, amount, probability, close date, company (the
  opportunity's account), owner, lead source and stage are read and written; whether the deal is open, won or lost
  follows its stage and is read only. Its contacts are its contact roles, the primary contact first; writing the list
  adds and removes roles to match it and makes the first contact primary, in one call that changes everything or
  nothing. At most 200 contacts can be added, and 200 removed, in one write. A name and a close date are required to
  create one; a deal created with no stage starts in the first open stage. The amount of an opportunity with products is
  the total of its products, so a write to it is refused. Every other field of the opportunity, standard or custom, is
  in `customFields`. A deleted deal goes to the Recycle Bin. Search finds deals by
  exact name.
- Tasks: list, get, create, update and delete, from tasks that are not calls. Subject, description, due date,
  status, priority, owner and links are read and written; when the task was completed is read only. A task links to
  at most one contact or lead and at most one company or deal; links to other records are left out. The due date has
  no time. Whether a task is done follows its status: writing done sends a status that agrees with it. A
  task owned by a queue has no owner. Every other field of the task, standard or custom, is in `customFields`. A
  deleted task goes to the Recycle Bin.
- Calls: list, get, create, update and delete, from tasks that are calls. Subject, description, owner, links, the
  day of the call, its direction (inbound or outbound), its length in seconds and its result are read and written.
  Salesforce keeps the day of a call and no time, so a call's time is midnight UTC and a write must give one. A call
  links as a task does. An internal call has no direction. A new call is saved closed, with the org's default closed
  task status. Every other field, standard or custom, is in `customFields`. A deleted call goes to the Recycle Bin.
- Meetings: list, get, create, update and delete, from events. Subject, description, location, owner, links, start,
  end and whether the meeting is all day are read and written. An all-day meeting starts at midnight UTC of its first
  day, ends at midnight UTC after its last day, and must be written that way. A change to the start, the end or
  all day reads the meeting first and keeps what the change leaves out; a new start with no end keeps the length. A
  meeting links as a task does. Attendees are not read or written yet. Every other field, standard or custom, is in
  `customFields`. A deleted meeting goes to the Recycle Bin.
- Notes: list, get, create, update and delete, from the classic `Note` object. The title, body and owner are read and
  written; a title is required. A note is on exactly one company, contact, lead or deal, which is set when the note is
  created and cannot change. A note on any other kind of record has no link. Whether the note is private is in
  `customFields`. A deleted note goes to the Recycle Bin.
- Emails: list, get, log, update and delete, from `EmailMessage` records, which an org has with Email-to-Case or
  Enhanced Email. Drafts are left out. The subject, text and HTML bodies, sender address, time and direction are read
  and set when the email is logged; Salesforce lets an update of a sent email change only whether it is externally
  visible and the custom fields, so an update writes `customFields` only. A logged email is stored as sent; nothing is
  sent. An email is about one company or deal. Its recipients, and the contacts and leads it involves, are not read or
  written yet, and it has no owner. Every other field is in `customFields`. A deleted email goes to the Recycle Bin.
- Deleted records: every object above lists the records deleted in the last 15 days, oldest deletion first, with the
  record a deleted company, contact or lead was merged into. When the Recycle Bin has been emptied the list goes back
  less far, and a request from before that time is refused, naming the time from which records can be listed.
- Pipelines: list and get. Salesforce sets the stages a deal can use per sales process; this connector does not read
  sales processes yet, so it gives one pipeline, `default`, named "Opportunity stages", with every active stage in
  order. Each stage's id is its API name.
- Field definitions: from Salesforce's describe of each object, standard and custom fields alike. A field type
  Gimble has no type for (such as a compound address) is listed as `unsupported`.
- Settings: the org's default time zone.
- Amounts, on accounts, opportunities and in custom fields: an amount with no currency is written in the currency
  of the record. In an org with several currencies, an amount with a currency sets the record to that currency, and
  Salesforce converts the record's other amounts to it, so all the amounts of one write must name the same currency.
  In an org with one currency, an amount in any other currency is refused.

## Not yet checked against a Salesforce org

These are taken from the documentation and wait for the live tests:

- The currency of an org with a single currency, which is why settings do not include a currency yet.
- The login host of sandboxes, and whether a refresh token is rotated.
- How many decimals a percent field keeps, and how long a list of fields may grow before Salesforce refuses a request.
- That an opportunity holds the API name of its stage, and how an opportunity with no contact roles, or with many,
  comes back.
- That one call can create an opportunity and its contact roles together, the roles naming the new opportunity.
- That a task holds the API name of its status, and that the filter that leaves out calls keeps tasks with no subtype.
- Tasks shared with several people, and recurring tasks.
- That the call fields are there in an org without Salesforce CRM Call Center, and that a call logged in Salesforce
  holds its date.
- That an event takes its date, time and length from its start and end alone, and what time of day the start of an
  all-day event holds. Group events and event series.
- Whether an org keeps its notes as `Note` records or as the newer enhanced notes (`ContentNote`), which this
  connector does not read.
- How the address fields of an email separate several addresses, and how an email's recipients come back through
  `EmailMessageRelation`. That an email logged with the status Sent sends nothing, and that its custom fields can be
  updated.
- That the list of deleted records accepts an end time inside the coming minute, and that the Recycle Bin keeps the
  record a merged record went into.

Home page: https://bluerival.com/oss/gimble/salesforce
