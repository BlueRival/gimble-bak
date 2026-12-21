## What it does

`@gimble/pipedrive` is the only code that knows the Pipedrive API. It reads and writes companies (organizations),
contacts (persons), leads, deals, tasks, calls, meetings and notes, with their custom fields.

It converts a lead to a deal, and reads users, pipelines with their stages, and the currency and time zone of the user
who signed in.

## Where it stands

It is not on npm yet. It is built from the samples in the Pipedrive API documentation, and it is published once it
passes the connector checks against a Pipedrive test account.

## Read more

[The connector's README](https://github.com/BlueRival/gimble/blob/main/packages/pipedrive/README.md) lists every object
and field, the sign-in, the request limits, and what is not yet checked against a real account.
