## What it does

`@gimble/testkit` is for people who write a connector. It holds a mock of `fetch` and a fake clock, so tests send no
request and never wait.

Its contract checks run a connector against recorded vendor responses and report each place where the connector breaks
the connector contract. Its live suite runs the same checks against a real test account of the vendor.

## Where it stands

It is not on npm yet. Every connector in the repository uses it from there.

## Read more

[The connector contract](https://github.com/BlueRival/gimble/blob/main/.agents/connector-contract.md) says what a
connector must do, and the [source of the testkit](https://github.com/BlueRival/gimble/tree/main/packages/testkit/src)
shows each check.
