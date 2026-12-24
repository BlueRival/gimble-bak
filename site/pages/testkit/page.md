## What it does

`@gimble/server/testkit` is for people who write a connector. It holds a mock of `fetch` and a fake clock, so tests send no
request and never wait.

Its contract checks run a connector against recorded vendor responses and report each place where the connector breaks
the connector contract. Its live suite runs the same checks against a real test account of the vendor.

## How to get it

It is part of the `@gimble/server` package on npm. Import it from `@gimble/server/testkit`.

## Read more

[The guide to the testkit](https://github.com/BlueRival/gimble/blob/main/docs/testkit.md) has an example for each
function. [The connector contract](https://github.com/BlueRival/gimble/blob/main/.agents/connector-contract.md) says
what a connector must do.
