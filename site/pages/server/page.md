## What it does

`@gimble/server` holds the types for users, companies, contacts, leads, deals, tasks, notes, calls and meetings, and the
functions that link a customer's CRM account and read and write it.

It handles sign-in, token refresh, rate limits, retries and pages of results the same way for every CRM. A connector
package adds one CRM.

## How to get it

```shell
npm install @gimble/server
```

The package `gimble` is a short name for it. It passes on the same functions, at the same version.

## Where it stands

It is an early preview, at version 0.0.x, and its interface will change. No connector is on npm yet, so it cannot reach
a CRM on its own.

## Read more

[The README](https://github.com/BlueRival/gimble#readme) describes each function.
