# @gimble/hubspot

The HubSpot connector for Gimble. Gimble puts one interface in front of many CRM systems; this package is the only
code that knows HubSpot's API.

## Status

In development and not published. It will be published once it passes the connector checks against a HubSpot test
account.

## Request limits

The connector paces requests to the limits of a HubSpot marketplace app: 110 requests per 10 seconds for each
connected account, and 5 per second for searches. A private app has lower limits, which depend on the account's plan.
When you connect with a private app's access token, pass the limits of that plan in `limitsOverride`.

Home page: https://bluerival.com/oss/gimble/hubspot
