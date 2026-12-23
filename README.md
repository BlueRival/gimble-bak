# gimble

<img src="https://bluerival.com/oss/gimble/_assets/_mascot/icon_center_300.png" alt="The gimble gibbon" width="180" align="right">

[![CI](https://github.com/BlueRival/gimble/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/BlueRival/gimble/actions/workflows/ci.yml)
[![Security](https://github.com/BlueRival/gimble/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/BlueRival/gimble/actions/workflows/security.yml)
[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/BlueRival/gimble/badge)](https://scorecard.dev/viewer/?uri=github.com/BlueRival/gimble)
[![npm](https://img.shields.io/npm/v/gimble)](https://www.npmjs.com/package/gimble)
[![Socket Badge](https://badge.socket.dev/npm/package/gimble)](https://badge.socket.dev/npm/package/gimble)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/BlueRival/gimble/blob/main/LICENSE)

**gimble reads and writes your customers' CRM data through one set of types, so the same code works whichever CRM
each customer uses.**

[Documentation and examples](https://bluerival.com/oss/gimble) |
[Change log](https://github.com/BlueRival/gimble/blob/main/CHANGELOG.md)

gimble is for applications that link their customers' CRM accounts: users, companies, contacts, leads, deals,
pipelines, tasks, notes, calls and meetings, custom fields included. This package is the part that is the same for
every CRM. Each CRM has its own connector package. It is at version 0.0.x: connectors for HubSpot, Salesforce and
Pipedrive are written but not on npm yet, so this package cannot reach a CRM on its own, and its interface will change.

- **Typed:** every record, input and result has a TypeScript type and a zod schema that checks it at run time.
- **No throws for expected outcomes:** not found, refused, rate limited and unsupported come back as results.
- **Stateless:** gimble keeps no data. Your application stores each connection and passes it in.
- **Both module systems:** ES modules, CommonJS and type declarations in one package.
- **One dependency:** zod.

<br clear="right">

## Install

```sh
npm install gimble
```

Runs on Node.js 22.12 or newer.

## Quick start

This function lists contacts on any connection, whichever CRM is behind it:

```ts
import type { Crm } from 'gimble';

async function firstContactNames(crm: Crm): Promise<string[]> {
  const page = await crm.contacts.list({ pageSize: 2 });
  // page: { ok: true, value: { items: [{ name: 'Ada Example', ... }, ...], nextCursor: '...' } }
  if (!page.ok) return [];
  return page.value.items.map((contact) => contact.name);
  // ['Ada Example', 'Ben Sample']
}
```

## Functions

| Function                          | What it does                                                         |
| --------------------------------- | -------------------------------------------------------------------- |
| [`startSetup`](#startsetup)       | Starts to link a customer's CRM account and gives the first step.    |
| [`continueSetup`](#continuesetup) | Takes the answers to a step and gives the next, until it is `ready`. |
| [`connect`](#connect)             | Opens a saved connection and gives a `Crm` handle.                   |
| [`inspect`](#inspect)             | Tells what is in a saved connection, without its credentials.        |
| [`change`](#change)               | Gives a saved connection with another connector version or limits.   |
| [`revoke`](#revoke)               | Ends the sign-in at the CRM.                                         |
| [`createLimiter`](#createlimiter) | Makes a rate limiter that handles of the same account can share.     |
| [`UsageError`](#usageerror)       | The error thrown when gimble is used in a way that can never work.   |

## Usage

```ts
import { connect, startSetup } from 'gimble';
```

```js
const { connect, startSetup } = require('gimble');
```

Every record, input and result type is exported, with the zod schema of the same name: for example `Contact`,
`ContactCreate`, `CrmError`, `Capabilities` and `SetupStep`. `Crm` is the type of a connection handle. Connector
authors import from `gimble/connector`, and test with
[`gimble/testkit`](https://github.com/BlueRival/gimble/blob/main/docs/testkit.md).

Every function that can fail for an expected reason returns a `Result`: `{ ok: true, value }`, or
`{ ok: false, error }` where `error.code` is one of the values of `ErrorCode`.

## startSetup

```ts
const step = await startSetup({ connector, options, returnUrl: 'https://app.example.com/crm/return' });
// { ok: true, value: { kind: 'redirect', setupId: '...', setup: '...', url: 'https://...' } }
```

Starts to link one CRM account. The step is a `form` to show, a `redirect` to the CRM's sign-in page, or `ready` with
the saved connection. Keep `setup` on your server, tied to the signed-in user, and never send it to a browser. Pass
`connection` to sign in again for a connection that exists. Connector options that are not valid throw `UsageError`.

## continueSetup

```ts
const next = await continueSetup({ connector, options, setup, input: { code: '...', state: '...' } });
// { ok: true, value: { kind: 'ready', connection: '...' } }
```

Takes the answers to the last step (form fields, or the query of the return URL) and gives the next step. Store the
`connection` of the `ready` step; it holds the credentials, so keep it as a secret. A setup expires, and an expired
or tampered `setup` returns an error result.

## connect

```ts
const opened = await connect({
  connector,
  options,
  connection: saved,
  update: (work) => store.update(connectionId, work),
});
// { ok: true, value: crm }
```

Opens a saved connection and sends nothing. `update` runs `work` on the newest saved connection and saves what it
returns, one at a time per connection, so a token refresh is never lost. Optional: `fetch`, `clock`, `logger`,
`hooks`, `limiter` and `fieldCacheTtlMs` (10 minutes by default). Call `crm.close()` when done with the handle.

## inspect

```ts
const summary = inspect({ connector, options, connection: saved });
// { ok: true, value: { connectorId: '...', connectorVersion: '...', ... } }
```

Tells the operator what a saved connection holds. It never gives credentials and sends nothing.

## change

```ts
const changed = change({ connector, options, connection: saved, version: '2' });
// { ok: true, value: '<new saved connection>' }
```

Gives a new saved connection with another connector version or other limits, and sends nothing. Save it inside
`update`, so it cannot overwrite a token refresh. Open handles keep what they have.

## revoke

```ts
const ended = await revoke({ connector, options, connection: saved });
// { ok: true, value: undefined }
```

Ends the sign-in at the CRM. Deleting the saved connection is up to your application.

## createLimiter

```ts
const limiter = createLimiter();
const crm = await connect({ connector, options, connection: saved, update, limiter });
```

Makes a limiter that counts requests in memory. Pass the same limiter to every handle of one CRM account in a
process, so they share its rate limits. It does not count across processes.

## UsageError

```ts
try {
  await startSetup({ connector, options: {}, returnUrl });
} catch (error) {
  // error instanceof UsageError: the connector options are not valid
}
```

Thrown only for a use of gimble that can never work, such as connector options that are not valid. Expected
outcomes are results, never throws.

## Contribute

See [CONTRIBUTING.md](https://github.com/BlueRival/gimble/blob/main/CONTRIBUTING.md) for how to build, test and open a
pull request.

## Security

Report a vulnerability privately as [SECURITY.md](https://github.com/BlueRival/gimble/blob/main/SECURITY.md) describes.

## License

[MIT](https://github.com/BlueRival/gimble/blob/main/LICENSE)
