import type { AppChanges, WatchChanges } from '../../src/contract/changes.js';
import type { ObjectHandlers } from '../../src/contract/connector.js';
import { fail } from '../../src/contract/outcome.js';
import type { VendorChange } from '../../src/contract/changes.js';
import { sameSecret } from '../../src/runtime/secret.js';

/** Object handlers without operations, so that a connection has these objects. */
export const watched: ObjectHandlers = { company: {}, contact: {} };

export const updated = { objectType: 'company', id: '7', change: 'updated' } as const;

const url = 'https://api.example.com/hooks';
const own = { url, retrySafe: true, auth: 'grant' } as const;
const refused = fail('permission_denied', 'This request did not come from the CRM.');

/** Changes of a vendor that sends a secret of the watch in a header. Every request carries `changes`. */
export function watchChanges(changes: readonly VendorChange[] = [updated]): WatchChanges {
  return {
    proof: 'watch',
    supports: { company: ['created', 'updated'], contact: ['deleted'], deal: ['updated'] },
    start: async ({ http }, { address, secret, objectTypes }) => {
      const value = { address, secret, objectTypes: objectTypes.join() };
      const sent = { ...own, operation: 'hook.create', method: 'POST', body: { kind: 'json', value } } as const;
      const made = await http.text(sent, ({ status }) =>
        status === 200 ? { kind: 'ok' } : { kind: 'error', error: fail('rejected', 'No room for a watch.').error },
      );
      return made.ok ? { ok: true, value: { attributes: { hook: 'h-1' } } } : made;
    },
    stop: async ({ http }, { attributes }) => {
      const sent = { ...own, operation: 'hook.delete', method: 'DELETE', url: `${url}/${attributes['hook'] ?? ''}` };
      const done = await http.text({ ...sent, method: 'DELETE' }, ({ status }) =>
        status === 404 ? { kind: 'error', error: fail('not_found', 'It is gone.').error } : { kind: 'ok' },
      );
      return done.ok ? { ok: true, value: undefined } : done;
    },
    read: ({ headers }, { secret }) =>
      sameSecret(headers['x-secret'] ?? '', secret) ? { ok: true, value: changes } : refused,
  };
}

/** Changes of a vendor that proves every request with a secret of the application, for all its accounts at once. */
export function appChanges(changes: readonly VendorChange[]): AppChanges {
  return {
    proof: 'app',
    supports: { company: ['updated'] },
    read: ({ headers }) => (headers['x-secret'] === 'app' ? { ok: true, value: changes } : refused),
  };
}
