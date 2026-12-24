## What it does

`@gimble/dynamics-365` is the only code that knows the API of Dynamics 365 Sales. It reads and writes companies
(accounts), contacts, leads, deals (opportunities), tasks, calls, meetings (appointments) and notes, and it converts
leads.

It also reads users, emails, pipelines, field definitions, and the base currency of the organization. Each business
process flow for deals is one pipeline, and a deal moves through its stages the way Microsoft requires.

## Where it stands

It is not on npm yet. It is built from Microsoft's documentation, and it is published once it passes the connector
checks against a Dynamics 365 Sales test environment.

## Read more

[The connector's README](https://github.com/BlueRival/gimble/blob/main/packages/dynamics-365/README.md) lists every
object and field, the sign-in, the request limits, and what is not yet checked against a real environment.
