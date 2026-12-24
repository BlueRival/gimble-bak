# @gimble/dynamics-365

The Dynamics 365 Sales connector for Gimble. Gimble puts one interface in front of many CRM systems; this package is the
only code that knows Microsoft's Dataverse Web API, which Dynamics 365 Sales is built on.

## Status

In development and not published. It is built from Microsoft's documentation, and will be published once it passes the
connector checks against a Dynamics 365 Sales test environment.

## Setup

You need a Microsoft Entra ID tenant to register your app in, and the role Application Developer or a higher one there. The clouds
for the US government and China are not supported.

### 1. Install

```sh
npm install @gimble/server @gimble/dynamics-365
```

The package is not on npm yet (see Status).

### 2. Register an application

From Microsoft: [Register an application](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app),
[add a redirect URI](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-redirect-uri),
[add a client secret](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials) and
[register an app for Dataverse](https://learn.microsoft.com/en-us/power-apps/developer/data-platform/walkthrough-register-app-azure-active-directory).

1. In the [Microsoft Entra admin center](https://entra.microsoft.com), open **Entra ID**, **App registrations**, and select
   **New registration**.
2. Enter a name. Under **Supported account types**, choose **Multiple Entra ID tenants**, so that customers can sign in. Select
   **Register**.
3. Copy the **Application (client) ID** from the overview page.
4. Open **Authentication**, select **Add Redirect URI**, choose **Web**, and enter your return address.
5. Open **API permissions**, select **Add a permission**, then the tab **APIs my organization uses**. Search for `Dataverse`,
   choose **Delegated permissions**, select `user_impersonation`, and add it.
6. Open **Certificates & secrets**, **Client secrets**, and select **New client secret**. Copy its **Value** at once: it is
   never shown again.

A client secret lasts at most 24 months. Make a new one and change `clientSecret` before it ends, or every link stops working.

### 3. Options

| Option           | Required | What it is                                                                                      |
| ---------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `clientId`       | yes      | The application (client) id.                                                                    |
| `clientSecret`   | yes      | The value of a client secret, not its id.                                                       |
| `defaultVersion` | no       | The version of the vendor's API for new connections. There is one so far, which is the default. |
| `timeoutMs`      | no       | How long a request may take, in milliseconds. The default is 30,000.                            |

### 4. Link an account

The code of a link is the same for every CRM. The [functions of `@gimble/server`](https://github.com/BlueRival/gimble#functions)
say what `setup`, `connection` and `update` are. [`createApp`](https://github.com/BlueRival/gimble#createapp) does these
steps for you; its return address is `<publicUrl>/callback`.

Setup first asks for the address of the environment, because one sign-in reaches one environment:

```js
import { connect, continueSetup, startSetup } from '@gimble/server';
import { dynamics365 } from '@gimble/dynamics-365';

const options = { clientId: '...', clientSecret: '...' };
const returnUrl = 'https://app.example.com/crm/callback';

let step = await startSetup({ connector: dynamics365, options, returnUrl });
// { ok: true, value: { kind: 'form', setup: '...', fields: [...] } }
if (step.ok)
  step = await continueSetup({
    connector: dynamics365,
    options,
    setup: step.value.setup,
    input: { environmentUrl: 'https://example.crm.dynamics.com' },
  });
// { ok: true, value: { kind: 'redirect', setup: '...', url: 'https://...' } }: send the browser to `url`

// At the return address, with the `setup` you kept and the query of the request:
const ready = await continueSetup({
  connector: dynamics365,
  options,
  setup,
  input: Object.fromEntries(url.searchParams),
});
// { ok: true, value: { kind: 'ready', connection: '...' } }: store `connection` as a secret

const opened = await connect({ connector: dynamics365, options, connection, update });
```

### 5. What your customer does

They enter the address that their browser shows when Dynamics 365 Sales is open, sign in with their work account, and approve
the app. In an organization that does not let users approve apps, an admin has to approve it. The link has the rights of the
user who signed in.

Microsoft replaces the refresh token on every refresh, and has no address that revokes one.

To receive changes, see [Changes](#changes).

## Live test

`npm run test:live -w @gimble/dynamics-365` runs the connector checks against a real Dynamics 365 Sales environment. It is never part of
`npm test` or CI. It reads these environment variables, and stops before any request when a required one is missing:

| Variable                          | What it holds                                                                                                                                                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GIMBLE_DYNAMICS_CLIENT_ID`       | Required: the application id of your Entra ID app registration.                                                                                                                                                     |
| `GIMBLE_DYNAMICS_CLIENT_SECRET`   | Required: a client secret of the same registration.                                                                                                                                                                 |
| `GIMBLE_DYNAMICS_ENVIRONMENT_URL` | Required: the address of the environment, such as `https://example.crm.dynamics.com`.                                                                                                                               |
| `GIMBLE_LIVE_SEED`                | Optional: the number that picks the test data. Each run logs the seed it used, so a failing run can be repeated.                                                                                                    |
| `GIMBLE_LIVE_PROFILE`             | Optional: `hard` writes names with quotes and accents and empties every field that can be emptied.                                                                                                                  |
| `GIMBLE_LIVE_RECORD`              | Optional: `1` saves every call of the run under `test/fixtures/`, without tokens and with the account replaced, for `npm test` to replay. Read the files before you commit them.                                    |
| `GIMBLE_LIVE_ADDRESS`             | Optional: a public https address that forwards to `http://localhost:8766` on your machine, such as that of a tunnel. With it, the run also checks that the CRM reports the records it creates, updates and deletes. |

The run prints an address. Open it in a browser and sign in to the test account. The browser then returns to
`http://localhost:8765/callback` on your machine, so add that address to the app at the CRM first.

The run creates records and deletes them at the end. Use an account that holds nothing else.

## Request limits

The connector paces requests to Microsoft's limits for one user: 6,000 in five minutes, and 50 at a time of the 52
allowed. Microsoft also limits the time that requests take to run. The connector does not pace that; it waits as long as
Microsoft asks and tries again.

## Objects

- Users: list, get and search by exact email address (active users only), read only. A disabled user is an archived user. Users that stand for an application are left out.
- Companies (accounts): list, get, create, update, delete, and search by exact name or by domain.
- Contacts: the same operations, with search by exact email or phone. A last name is required. A contact holds three
  email addresses and one phone number of each kind.
- Leads: the same as contacts, and convert. A disqualified lead is an archived one. Microsoft requires a topic on a lead;
  a new lead gets its company name as topic, or else its own name, unless `customFields.subject` gives one.
- Deals (opportunities): list, get, create, update, delete, and search by exact name. A deal links to one contact.
- Pipelines: list and get, read only. Each business process flow that a deal can be in is one pipeline, with two more
  stages to win and to lose a deal. Deals that are in no flow are in the pipeline `default`.
- The stage of a deal: moving a deal goes through every stage on the way, one request each, as Microsoft requires. A deal
  that is won or lost cannot be moved; that returns `unsupported`. Reading deals takes up to three requests more for each
  page, and one more for each flow, and a page holds at most 200 deals.
- Tasks, calls and meetings (appointments): list, get, create, update and delete. Each is linked to one company, contact,
  deal or lead. The contacts on a call or a meeting are also in its links when it is read.
  - A task's due date has a time. A task that is done has the status Completed.
  - The length of a call is written in whole minutes. A call stays open in Dynamics 365 after it is written, because
    Microsoft does not allow changes to a completed one.
  - The attendees of a meeting are set when it is created, as contacts, leads, users or companies.
- Notes: list, get, create, update and delete. A note belongs to one record, which cannot change.
- Emails: list and get, read only.
- Every other column, standard or custom, is in `customFields`. A lookup can be written when it points to one kind of
  record that Gimble has.
- Deleted records are not listed, since Microsoft reports them only to a client that keeps a token between calls.
- Settings: the base currency of the organization. A record keeps all its amounts in one currency.

## Changes

`crm.changes.watch` registers a webhook in the environment, with one step for each table and kind of change, and
`crm.changes.stop` removes them. Every object is reported when it is created, updated or deleted, except pipelines, which
are not reported, and users, who are not deleted.

- The user who signed in must be allowed to register webhooks. Most users are not.
- Starting a watch sends up to three requests for each object, and two more.
- Dynamics 365 tries a request again only once, and only when the network fails. So list with `modifiedSince` too.

## Not yet checked against a Dynamics 365 Sales environment

These are inferred from the documentation, or are not stated in it, and wait for the live tests:

- The names under which a task, call, meeting or note is linked to a lead or a deal.
- The order of the stages of a flow. They are put in the order of their categories.
- The address of the call that gives the path of a deal through its flow, and the order of the stages in its answer.
- Whether the flows that come with Dynamics 365 Sales link to the deal under the name `opportunityid`.
- The answer to a lead conversion, and whether a converted lead names its contact, company and deal.
- How attendees are written, and how the times of an all-day meeting are kept.
- Whether the table a lookup points to is named for a lookup with only one possible table.
- The status of the answer to a duplicate, and to a change of a record that is closed.
- What registering a webhook needs, which role allows it, and whether the address keeps its own query.
- Whether moving a deal in its flow is reported as an update of the deal.

Home page: https://bluerival.com/oss/gimble/dynamics-365
