# gimble

[![CI](https://github.com/BlueRival/gimble/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/BlueRival/gimble/actions/workflows/ci.yml)
[![Security](https://github.com/BlueRival/gimble/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/BlueRival/gimble/actions/workflows/security.yml)
[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/BlueRival/gimble/badge)](https://scorecard.dev/viewer/?uri=github.com/BlueRival/gimble)
[![npm](https://img.shields.io/npm/v/gimble)](https://www.npmjs.com/package/gimble)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

gimble is a TypeScript library for applications that talk to their customers' CRM systems. Each customer uses their
own CRM; the application reads and writes users, companies, contacts, leads, deals, pipelines, tasks, notes, calls
and meetings, custom fields included, through one set of types, whichever CRM is behind each link.

Home page: https://bluerival.com/oss/gimble

## Where it stands

gimble is in early development, at version 0.0.x. The core package is on npm. No connector for a CRM is published
yet, so gimble cannot reach a CRM on its own, and the interfaces will change. The plan is HubSpot first, then
Salesforce, Pipedrive, Zoho CRM, Dynamics 365 Sales and Freshsales.

## Install

```sh
npm install gimble
```

gimble supports Node.js 22.12 or newer, 24, and 26 or newer. It ships ES modules, CommonJS and type declarations.

## Example

This function works with every connection, whichever CRM is behind it:

```ts
import type { Contact, Crm } from 'gimble';

async function findContact(crm: Crm, id: string): Promise<Contact | undefined> {
  const result = await crm.contacts.get(id);
  return result.ok ? result.value : undefined;
}
```

## Packages

| Package           | What it is                                                                                |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `gimble`          | Everything that is the same for every CRM: the unified types, `connect`, and the runtime. |
| `@gimble/testkit` | Mocks and the contract suite for writing and testing a connector. Not on npm yet.         |
| `@gimble/<crm>`   | One connector per CRM. None published yet.                                                |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Security reports: [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
