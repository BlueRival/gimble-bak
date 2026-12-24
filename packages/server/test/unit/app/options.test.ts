import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { type AppInput, createApp } from '../../../src/app.js';
import type { JsonObject } from '../../../src/contract/json.js';
import { UsageError } from '../../../src/contract/usage-error.js';
import { memoryStorage } from '../../support/memory-storage.js';
import { mockConnector } from '../../support/mock-connector.js';

const publicUrl = 'https://app.example.com/crm';
const own = { clientId: 'id-1', clientSecret: 'secret-1' };

/** An application whose customers each bring a client id of their own. */
function world() {
  const { rows, storage } = memoryStorage();
  const seen: JsonObject[] = [];
  const connector = mockConnector({
    auth: { apply: () => ({}), authorizationUrl: ({ state }) => `https://login.example.com/?state=${state}` },
  });
  const checked = {
    ...connector,
    configure: (options: JsonObject) => {
      if (typeof options['clientId'] !== 'string') throw new UsageError('clientId: This must be text.');
      if (options['broken'] === true) throw new Error('A bug.');
      seen.push(options);
      return connector.configure(options);
    },
  };
  const target: AppInput['target'] = async (name, _owner, options) =>
    Promise.resolve(
      name === 'crm' && options ? { connector: checked, options: { region: 'us', ...options } } : undefined,
    );
  const app = createApp({ publicUrl, returnTo: publicUrl, storage, keys: [randomBytes(32)], target });
  const start = async (owner: string) => {
    const init = { method: 'POST', headers: { origin: 'https://app.example.com' }, body: '{"target":"crm"}' };
    return (await app.handle(new Request(`${publicUrl}/setups`, init), { user: 'pat', owner })).status;
  };
  return { app, rows, seen, start };
}

describe('the options of a customer', () => {
  it('are used for that customer only, together with those of the application', async () => {
    const { app, seen, start } = world();
    expect(await start('acme')).toBe(404);
    expect(await app.options.set({ owner: 'acme', target: 'crm', options: own })).toEqual({ ok: true });
    expect([await start('acme'), await start('globex')]).toEqual([200, 404]);
    expect(seen.at(-1)).toEqual({ region: 'us', ...own });
  });

  it('are replaced as a whole, and are gone after they are deleted', async () => {
    const { app, rows, seen, start } = world();
    await app.options.set({ owner: 'acme', target: 'crm', options: { ...own, extra: 'x' } });
    await app.options.set({ owner: 'acme', target: 'crm', options: { clientId: 'id-2' } });
    await start('acme');
    expect(seen.at(-1)).toEqual({ region: 'us', clientId: 'id-2' });
    expect([...rows.values()].filter(({ collection }) => collection === 'options')).toHaveLength(1);
    expect(await app.options.delete({ owner: 'acme', target: 'crm' })).toBe(true);
    expect(await app.options.delete({ owner: 'acme', target: 'crm' })).toBe(false);
    expect(await start('acme')).toBe(404);
  });

  it('are stored encrypted, and listed by the name of the target only', async () => {
    const { app, rows } = world();
    await app.options.set({ owner: 'acme', target: 'crm', options: own });
    expect(JSON.stringify([...rows.values()])).not.toMatch(/id-1|secret-1/);
    expect(await app.options.list({ owner: 'acme' })).toEqual(['crm']);
    expect(await app.options.list({ owner: 'globex' })).toEqual([]);
  });

  it('are refused, and not stored, when the connector or the application refuses them', async () => {
    const { app, rows } = world();
    const wrong = await app.options.set({ owner: 'acme', target: 'crm', options: { clientId: 1 } });
    expect(wrong).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
    const none = await app.options.set({ owner: 'acme', target: 'none', options: own });
    expect(none).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(rows.size).toBe(0);
  });

  it('cannot be mixed up between customers whose names run together', async () => {
    const { app } = world();
    await app.options.set({ owner: 'a","crm', target: 'crm', options: own });
    expect(await app.options.delete({ owner: 'a', target: 'crm","crm' })).toBe(false);
    expect(await app.options.list({ owner: 'a","crm' })).toEqual(['crm']);
  });

  it('stop a sign-in as an error of the application when the stored value was damaged', async () => {
    const { app, rows, start } = world();
    await app.options.set({ owner: 'acme', target: 'crm', options: own });
    for (const [key, row] of rows) rows.set(key, { ...row, value: 'short' });
    expect(await start('acme')).toBe(500);
    expect(await app.options.list({ owner: 'acme' })).toEqual([]);
  });

  it('do not hide a fault in the connector itself', async () => {
    const { app } = world();
    const broken = app.options.set({ owner: 'acme', target: 'crm', options: { ...own, broken: true } });
    await expect(broken).rejects.toThrow('A bug.');
  });
});
