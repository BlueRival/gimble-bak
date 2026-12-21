# @gimble/pipedrive

The Pipedrive connector for Gimble. Gimble puts one interface in front of many CRM systems; this package is the only
code that knows Pipedrive's API.

## Status

In development and not published. It is built from the samples in Pipedrive's API documentation, and will be published
once it passes the connector checks against a Pipedrive test account.

## Sign-in

- With your Pipedrive app's `clientId` and `clientSecret`, setup sends the user to Pipedrive to approve the app. The
  app's scopes are set in Pipedrive's Developer Hub, not by the connector. Users need the `users:read` scope.
- Without them, setup asks for a user's personal API token.

Each sign-in links one Pipedrive company. OAuth requests go to the company's own host, which Pipedrive names at
sign-in.

## Request limits

The connector paces requests to 80 per 2 seconds for each sign-in, the limit of an OAuth app on Pipedrive's lowest
plan, and searches to 10 per 2 seconds on every plan. Higher plans allow more. API tokens have a lower limit of their
own; when you connect with API tokens, pass that limit in `limitsOverride`.

## Objects

- Users: list and get, read only. A list holds every user in one page. A user who is not active is an archived user,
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
- Deals: list, get, create, update, delete, and list deleted; no search. Name, amount, probability, expected close date, lost
  reason, company, owner, pipeline, stage and one contact can be read and written. Source, outcome, close time and
  archived status are read only. Each pipeline lists a won and a lost stage, `won:<pipeline id>` and
  `lost:<pipeline id>`: moving a deal to one of them closes it as won or lost and keeps its real stage, and moving it to
  a real stage opens it again. While a deal is open its close date is the expected one; once closed it is the day it
  closed. With `includeArchived`, the archived deals follow the others in the same list. Deleted deals are listed for
  30 days after the delete; each one is listed by id, without the time of the delete.
- Custom fields: the version 2 field lists. Standard fields that back no unified field, such as LinkedIn, can be read
  as custom fields but not written. Address, time and range fields are not converted. An account with more than 500
  fields on one object gets an `unsupported` answer to its field list.
- Settings: the default currency and time zone are those of the user who signed in.

## Not yet checked against a Pipedrive account

These are taken from the documentation and wait for the live tests:

- The shape in which each type of custom field value is returned.
- The currency of annual revenue, which is why it is not read.
- The field codes of the standard organization and person fields in the field lists.
- The email and phone labels Pipedrive takes besides `work` and `home`.
- Whether deleting a deal changes its update time, which would let a list of deleted deals start at a time.
- Whether a person's title, birthday and postal address can be written on accounts with contact sync.

Home page: https://bluerival.com/oss/gimble/pipedrive
