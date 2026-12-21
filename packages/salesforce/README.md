# @gimble/salesforce

The Salesforce connector for Gimble. Gimble puts one interface in front of many CRM systems; this package is the only
code that knows Salesforce's API.

## Status

In development and not published. It is built from the samples in Salesforce's API documentation, and will be
published once it passes the connector checks against a Salesforce test org. The live test is not written yet.

## Sign-in

- Pass your external client app's `clientId` and `clientSecret`. Setup sends the user to Salesforce to approve the
  app, with PKCE, and asks for the `api` and `refresh_token` scopes. The app must allow both.
- `loginHost` is `login.salesforce.com` unless you pass another: `test.salesforce.com` or an org's My Domain host
  (`<name>.my.salesforce.com`).
- Each sign-in links one Salesforce org. Every request goes to the org's own host, which Salesforce names at sign-in.
- Salesforce does not say when an access token expires: it lasts as long as the org's session timeout. When a request
  is refused for the token, the connector gets a new one with the refresh token. Revoking a link revokes the refresh
  token, which ends its access tokens too.

## Request limits

The connector paces requests to the limits of a Developer Edition org: 15,000 a day and 5 at a time. Other editions
allow more, by edition and licenses; pass your org's limits in `limitsOverride` to use them. A request refused because
a limit is used up reads as `quota_exhausted`.

## Objects

- Users: list and get, read only. Name, first and last name, email, status and time zone are read. A user who cannot
  log in (`IsActive` false) is archived, and is listed only when `includeArchived` is set. Lists come in Salesforce's
  page size, up to 2,000 users; `pageSize` is not used. A list of changes uses `SystemModstamp` at whole seconds, and
  Salesforce documents that this time does not change for every field change, so such a list may miss a change.
- Settings: the org's default time zone.

## Not yet checked against a Salesforce org

These are taken from the documentation and wait for the live tests:

- The currency of an org with a single currency, which is why settings do not include a currency yet.
- The login host of sandboxes, and whether a refresh token is rotated.

Home page: https://bluerival.com/oss/gimble/salesforce
