# Trailboss

Trailboss is an open-source TypeScript library that puts one interface in front of many CRM systems. Your
application links its customers' CRM accounts, then reads and writes contacts, companies, deals and more through
one set of types, whichever CRM each customer uses.

## Status

Trailboss is in early development. This package is the part that is the same for every CRM. No connector for a CRM is
published yet, so it cannot reach a CRM on its own. The interfaces will change, so do not use it in production.

## Install

```sh
npm install trailboss
```

## Example

This function works with every connection, whichever CRM is behind it:

```ts
import type { Contact, Crm } from 'trailboss';

async function findContact(crm: Crm, id: string): Promise<Contact | undefined> {
  const result = await crm.contacts.get(id);
  return result.ok ? result.value : undefined;
}
```

## Links

- [Home page](https://bluerival.com/oss/trailboss)
- [Source code](https://github.com/BlueRival/trailboss)
- [Issues](https://github.com/BlueRival/trailboss/issues)

## License

MIT
