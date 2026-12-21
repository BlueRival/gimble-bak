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

The connector paces requests to 80 per 2 seconds for each connected company, the limit of an OAuth app on Pipedrive's
lowest plan. Higher plans allow more. API tokens have a lower limit of their own; when you connect with API tokens,
pass that limit in `limitsOverride`.

## Objects

- Users: list and get, read only. A list holds every user in one page. A user who is not active is an archived user,
  and is listed only when `includeArchived` is set. Pipedrive keeps a user's full name only, so `firstName` and
  `lastName` are not read.
- Settings: the default currency and time zone are those of the user who signed in.

Home page: https://bluerival.com/oss/gimble/pipedrive
