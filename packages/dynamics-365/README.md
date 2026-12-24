# @gimble/dynamics-365

The Dynamics 365 Sales connector for Gimble. Gimble puts one interface in front of many CRM systems; this package is the
only code that knows Microsoft's Dataverse Web API, which Dynamics 365 Sales is built on.

## Status

In development and not published. It is built from Microsoft's documentation, and will be published once it passes the
connector checks against a Dynamics 365 Sales test environment.

## Live test

`npm run test:live -w @gimble/dynamics-365` runs the connector checks against a real Dynamics 365 Sales environment. It is never part of
`npm test` or CI. It reads these environment variables, and stops before any request when a required one is missing:

| Variable                          | What it holds                                                                                                                                                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GIMBLE_DYNAMICS_CLIENT_ID`       | Required: the application id of your Entra ID app registration.                                                                                                                                                     |
| `GIMBLE_DYNAMICS_CLIENT_SECRET`   | Required: a client secret of the same registration.                                                                                                                                                                 |
| `GIMBLE_DYNAMICS_ENVIRONMENT_URL` | Required: the address of the environment, such as `https://example.crm.dynamics.com`.                                                                                                                               |
| `GIMBLE_LIVE_SEED`                | Optional: the number that picks the test data. Each run logs the seed it used, so a failing run can be repeated.                                                                                                    |
| `GIMBLE_LIVE_RECORD`              | Optional: `1` saves every call of the run under `test/fixtures/`, without tokens and with the account replaced, for `npm test` to replay. Read the files before you commit them.                                    |
| `GIMBLE_LIVE_ADDRESS`             | Optional: a public https address that forwards to `http://localhost:8766` on your machine, such as that of a tunnel. With it, the run also checks that the CRM reports the records it creates, updates and deletes. |

The run prints an address. Open it in a browser and sign in to the test account. The browser then returns to
`http://localhost:8765/callback` on your machine, so add that address to the app at the CRM first.

The run creates records and deletes them at the end. Use an account that holds nothing else.

## Sign-in

- Register an application in Microsoft Entra ID that accepts accounts in any organization, add the delegated permission
  `user_impersonation` of Dynamics CRM, and pass its `clientId` and `clientSecret`.
- Setup asks for the address of the environment, such as `https://example.crm.dynamics.com`. One sign-in reaches one
  environment. The clouds for the US government and China are not supported.
- Microsoft replaces the refresh token on every refresh, and has no address that revokes one.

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
