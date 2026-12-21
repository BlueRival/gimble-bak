## What it does

`@gimble/salesforce` is the only code that knows the Salesforce API. It reads and writes companies (accounts), contacts,
leads, deals (opportunities), tasks, calls, meetings (events), notes and emails.

It also reads users, pipelines, field definitions and the org's time zone. Each object lists the records deleted in the
last 15 days. Custom fields are read with every object, and written where Salesforce allows it.

## Where it stands

It is not on npm yet. It is built from the samples in the Salesforce API documentation, and it is published once it
passes the connector checks against a Salesforce test org.

It does not yet read the recipients of an email, the attendees of a meeting or the org's default currency.

## Read more

[The connector's README](https://github.com/BlueRival/gimble/blob/main/packages/salesforce/README.md) lists every object
and field, the sign-in, the request limits, and what is not yet checked against a real org.
