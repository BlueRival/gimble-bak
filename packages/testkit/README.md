# @gimble/testkit

<img src="https://bluerival.com/oss/gimble/_assets/_mascot/icon_center_300.png" alt="The gimble gibbon" width="180" align="right">

[![CI](https://github.com/BlueRival/gimble/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/BlueRival/gimble/actions/workflows/ci.yml)
[![Security](https://github.com/BlueRival/gimble/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/BlueRival/gimble/actions/workflows/security.yml)
[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/BlueRival/gimble/badge)](https://scorecard.dev/viewer/?uri=github.com/BlueRival/gimble)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/BlueRival/gimble/blob/main/LICENSE)

**@gimble/testkit tests a gimble connector against the connector contract, without sending a request or waiting.**

[Documentation and examples](https://bluerival.com/oss/gimble/testkit) |
[Change log](https://github.com/BlueRival/gimble/blob/main/CHANGELOG.md)

It is for people who write a connector: the package that lets [gimble](https://www.npmjs.com/package/gimble) talk to
one CRM. An application that uses gimble does not need it.

- **One suite for every connector:** the same checks run on each connector and on each version of it.
- **No network:** the CRM's responses come from fixture files.
- **No waiting:** retries and rate limits run on a mock clock.
- **Any test framework:** the suite returns a report, and your test asserts on it.
- **Live runs:** the same program can run against a real test account and save its calls as fixtures.

<br clear="right">

## Install

The package is not on npm yet. The connectors in the gimble repository use it from there. Once it is published:

```shell
npm install --save-dev @gimble/testkit
```

It runs on Node.js 22.12 or newer, 24, or 26 or newer.

## Quick start

This is the whole contract test of a connector, here with vitest:

```javascript
import { fileURLToPath } from 'node:url';
import { contractChecks, loadFixtures, runConnectorContract } from '@gimble/testkit';
import { expect, test } from 'vitest';
import { myCrm } from '../src/index.js';

const fixtures = await loadFixtures(fileURLToPath(new URL('./fixtures', import.meta.url)));
const options = { clientId: 'client-1', clientSecret: 'secret-1' };
const report = await runConnectorContract({ connector: myCrm, options, fixtures });

test.each(contractChecks)('the connector passes the %s check', (check) => {
  expect(report.filter((result) => result.check === check && !result.passed)).toEqual([]);
});
```

A failed check says what is wrong: `{ check: 'grants', passed: false, message: 'The grant type api_key needs
auth.verifyApiKey.' }`.

## Functions

| Export                                          | What it does                                                          |
| ----------------------------------------------- | --------------------------------------------------------------------- |
| [`runConnectorContract`](#runconnectorcontract) | Runs every contract check on a connector and returns a report.        |
| [`contractChecks`](#runconnectorcontract)       | The name of every check, in the order of the report.                  |
| [`loadFixtures`](#loadfixtures)                 | Reads a folder of fixture files and checks each one.                  |
| [`mockFetch`](#mockfetch-and-json)              | A `fetch` that answers with what you give it and keeps every request. |
| [`json`](#mockfetch-and-json)                   | Makes a JSON response for `mockFetch`.                                |
| [`fakeClock`](#fakeclock)                       | A clock that moves only when the test moves it.                       |
| [`runLive`](#runlive-and-runlivesuite)          | Signs in to a real test account and runs the live suite.              |
| [`runLiveSuite`](#runlive-and-runlivesuite)     | Runs the live suite on a connection you opened.                       |
| [`generate`](#generate)                         | Makes sample records that fit what a connection supports.             |
| [`recordingFetch`](#recordingfetch-and-scrubof) | Wraps a `fetch` and keeps each request and its response.              |
| [`scrubOf`](#recordingfetch-and-scrubof)        | Replaces secrets and account ids in a text.                           |

## Usage

The package works with `import` and with `require`, and brings its own TypeScript types. The type of what a function
takes and gives is exported with it, such as `ContractReport`, `Fixtures`, `MockFetch`, `FakeClock` and `LiveReport`.

## runConnectorContract

```javascript
const report = await runConnectorContract({ connector: myCrm, options, fixtures });
const failed = report.filter((result) => !result.passed);
```

It checks the connector's own data first, such as a sign-in type without the functions it needs. Then it opens a
connection for each fixture and makes the call the way an application would. It checks what comes back, the request that
was sent, retries, token refresh, the allowed hosts, and that no vendor name or message reaches the application.

Each entry of the report names its check, and the version and object when it has them. A check without a fault gives one
passing entry. It needs fixtures for every operation and field the connector lists: a missing one is a failed check.
Every check is described in
[the connector contract](https://github.com/BlueRival/gimble/blob/main/.agents/connector-contract.md), sections 8 and 9.

## loadFixtures

```javascript
const fixtures = await loadFixtures('/path/to/my-connector/test/fixtures');
```

It reads this layout, where `<version>` is a version of the connector:

| File                             | What it holds                                                 |
| -------------------------------- | ------------------------------------------------------------- |
| `<version>/<object>/<case>.json` | One call: its input, the responses, and the expected outcome. |
| `<version>/fields/<object>.json` | The object's field definitions.                               |
| `<version>/settings.json`        | The settings of the CRM account.                              |
| `<version>/capabilities.json`    | What the connection supports after the connector narrows it.  |
| `<version>/setup.json`           | The sign-in.                                                  |

One call, `v1/company/not-found.json`:

```json
{
  "source": "https://example.com/docs/companies",
  "operation": "get",
  "input": { "id": "41" },
  "request": { "method": "GET", "url": "https://api.example.com/companies/41" },
  "responses": [{ "status": 404, "body": { "error": "missing" } }],
  "expect": { "ok": false, "code": "not_found", "retryable": false }
}
```

It throws one `UsageError` that lists every file that is outside the layout, is not JSON, or does not fit its schema.

## mockFetch and json

```javascript
const network = mockFetch(() => json(200, { id: '41' }));
const response = await network.fetch('https://api.example.com/deals/41');
await response.json(); // { id: '41' }
network.sent[0].url.pathname; // '/deals/41'
network.sent[0].method; // 'GET'
```

The function you pass gets each request and its number, counted from 0. It returns a `Response`, an `Error` for a
request that fails, or `'never'` for one that is answered only when it is aborted. Pass `network.fetch` as the `fetch` of
`connect`.

## fakeClock

```javascript
const clock = fakeClock();
const waiting = clock.sleep(5000).then(() => 'awake');
await clock.whenSleeping(5000);
clock.advance(5000);
await waiting; // 'awake'
```

It starts at 2026-01-01T00:00:00Z. `whenSleeping` resolves when something sleeps for exactly that many milliseconds, so
a test never guesses when to move the time. Pass it as the `clock` of `connect`.

## runLive and runLiveSuite

```javascript
const report = await runLive({
  connector: myCrm,
  options: {},
  inputs: { apiToken: process.env.MY_CRM_TOKEN },
  seed: 1,
});
report.ok && report.live.passed; // true when every step passed
```

Use a test account, never a real one: the suite writes to it. For every object the connection lists, it creates a
record, reads, updates, finds and deletes it. It changes only records it created, and deletes them at the end, also after
a failure. At the start it also deletes records that an earlier run left behind more than a day ago, which it knows by
their tag.

A failure of the CRM is a problem in the report, not a throw. Run again with the same `seed` to use the same values. With
`fixtures`, a folder, `runLive` saves each call there as a fixture, with the inputs and the account id replaced. Read
those files before you publish them.

`runLiveSuite` takes a `crm` you opened with `connect`, for a CRM that needs a sign-in page.

## generate

```javascript
const { create, update } = generate({
  objectType: 'company',
  capabilities: capabilities.objects.company,
  fields,
  seed: 1,
  now: Date.now(),
  tag: 'my-test',
});
```

`create` is the input of a new record and `update` is a change to it. They hold values only for fields the connection
can write. The same input always gives the same values. Every email address, phone number and web site is from a range
kept for examples. With `profile: 'hard'` the values have quotes, accents and the largest numbers a field takes.

## recordingFetch and scrubOf

```javascript
const recording = recordingFetch(network.fetch);
await recording.fetch('https://api.example.com/deals/41?limit=1');
recording.take()[0].request; // { method: 'GET', url: 'https://api.example.com/deals/41', query: { limit: '1' } }

const scrub = scrubOf(['12345', 'my-token']);
scrub('account 12345, token my-token'); // 'account 90001, token secret-2'
```

`take` gives the exchanges since the last `take` and forgets them. `scrubOf` replaces a secret only where it stands
alone, not inside a longer word or number.

## Contribute

Issues and pull requests are welcome. Read
[CONTRIBUTING.md](https://github.com/BlueRival/gimble/blob/main/CONTRIBUTING.md) first.

## Security

Report a vulnerability in private, as [SECURITY.md](https://github.com/BlueRival/gimble/blob/main/SECURITY.md) says.

## License

MIT. See [LICENSE](https://github.com/BlueRival/gimble/blob/main/LICENSE).
