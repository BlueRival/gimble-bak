## What it does

`@gimble/freshsales` is the only code that knows the API of Freshsales. It reads and writes companies (accounts),
contacts, deals, tasks and meetings (appointments), and it writes notes.

It also reads users, deal pipelines and field definitions, and the currency of an account that has one. Freshsales has
no separate leads: a lead there is a contact.

## Where it stands

It is not on npm yet. It is built from the documentation of Freshworks, and it is published once it passes the
connector checks against a Freshsales test account.

## Read more

[The connector's README](https://github.com/BlueRival/gimble/blob/main/packages/freshsales/README.md) lists every
object and field, the sign-in, the request limits, and what is not yet checked against a real account.
