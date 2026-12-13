# Gimble

Gimble is an open-source TypeScript library that will put one interface in front of many CRM systems. Your
application will link its customers' CRM accounts, then read and write contacts, companies, deals and more through
one set of types, whichever CRM each customer uses.

## Status

Gimble is in early development. Version 0.0.1 contains draft TypeScript interfaces only. It has no runtime code and
cannot connect to a CRM yet. The interfaces will change, so do not use this version in production.

## Install

```sh
npm install gimble
```

## Example

This function works with any object that implements the draft `Connection` interface:

```ts
import type { Connection, Contact, Result } from 'gimble';

async function findContact(connection: Connection, id: string): Promise<Contact | undefined> {
  const result: Result<Contact> = await connection.contacts.get(id);
  return result.ok ? result.value : undefined;
}
```

## Links

- [Home page](https://bluerival.com/gimble)
- [Source code](https://github.com/BlueRival/gimble)
- [Issues](https://github.com/BlueRival/gimble/issues)

## License

MIT
