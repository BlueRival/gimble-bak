// Compiled, never run: each marked line is a wrong use of the API, and the type check fails if it compiles.
import type { Connector, Crm, UpdateConnection } from '../../src/index.js';
import { connect } from '../../src/index.js';

export async function usesAConnection(crm: Crm): Promise<void> {
  // @ts-expect-error A call gives a promise: await it before reading the result.
  crm.contacts.get('c-1').ok;

  // @ts-expect-error There is no way around the interface to the vendor's API.
  JSON.stringify(crm.raw);

  // @ts-expect-error Every connection has the same operations; none is added for one CRM.
  await crm.contacts.upsert({ firstName: 'Pat' });

  // @ts-expect-error Only the object types of the unified model have fields.
  await crm.fields.list('invoice');

  // @ts-expect-error A new record takes only the fields of the unified model; custom fields go in customFields.
  await crm.contacts.create({ firstName: 'Pat', nickname: 'P' });

  const listed = await crm.contacts.list();
  if (listed.ok) {
    // @ts-expect-error A page is read-only.
    listed.value.items.push();
  }

  const capabilities = await crm.capabilities();
  if (capabilities.ok) {
    // @ts-expect-error What a connection supports is read, never set by the client.
    capabilities.value.objects = {};
  }
}

export async function opensAConnection(connector: Connector, update: UpdateConnection): Promise<void> {
  // @ts-expect-error connect needs the function that saves a refreshed connection.
  await connect({ connector, options: {}, connection: 'saved' });

  // @ts-expect-error The connection is the saved value that setup gave, not an object.
  await connect({ connector, options: {}, connection: { token: 't' }, update });
}
