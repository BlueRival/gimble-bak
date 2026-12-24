## What it does

`@gimble/zoho-crm` is the only code that knows the Zoho CRM API. It reads and writes companies (accounts), contacts,
leads, deals, tasks, calls, meetings (events) and notes, and it converts leads.

It also reads users, pipelines, field definitions, and the home currency and time zone of the organization. Records
deleted in the last 60 days are listed for every object except notes. It works with all eight Zoho data centers.

## Where it stands

It is not on npm yet. It is built from the Zoho CRM API documentation, and it is published once it passes the connector
checks against a Zoho CRM test organization.

## Read more

[The connector's README](https://github.com/BlueRival/gimble/blob/main/packages/zoho-crm/README.md) lists every object
and field, the sign-in, the request limits, and what is not yet checked against a real organization.
