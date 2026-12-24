import { randomBytes } from 'node:crypto';
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/app.js';
import { memoryStorage } from '../../support/memory-storage.js';

const publicUrl = 'https://app.example.com/crm';
const settings = { seed: 20261223, numRuns: 200 };

describe('handle', () => {
  it('answers any request with a refusal and stores nothing, whatever its path, query and body are', async () => {
    const { rows, storage } = memoryStorage();
    const target = async () => Promise.resolve(undefined);
    const app = createApp({ publicUrl, returnTo: publicUrl, storage, keys: [randomBytes(32)], target });
    const place = fc.constantFrom('/setups', '/setups/', '/connections/', '/callback', '/');
    const body = fc.oneof(
      fc.string(),
      fc.json(),
      fc.record({ target: fc.string() }).map((each) => JSON.stringify(each)),
    );
    const sent = fc.record({ method: fc.constantFrom('POST', 'DELETE'), place, rest: fc.webPath(), body });
    await fc.assert(
      fc.property(sent, fc.webQueryParameters(), async ({ method, place: start, rest, body: text }, query) => {
        const url = `${publicUrl}${start}${rest}?${query}`;
        const headers = { origin: 'https://app.example.com' };
        const got = await app.handle(new Request(url, { method, headers, body: text }), { user: 'u', owner: 'o' });
        expect([404, 422]).toContain(got.status);
        expect(rows.size).toBe(0);
      }),
      settings,
    );
  });

  it('sends the browser back to the application only, whatever the CRM page adds to the address', async () => {
    const target = async () => Promise.resolve(undefined);
    const { storage } = memoryStorage();
    const app = createApp({ publicUrl, returnTo: publicUrl, storage, keys: [randomBytes(32)], target });
    await fc.assert(
      fc.property(fc.webQueryParameters(), async (query) => {
        const got = await app.handle(new Request(`${publicUrl}/callback?${query}`), { user: 'u', owner: 'o' });
        expect(got.headers.get('location')).toBe(`${publicUrl}?error=not_found`);
      }),
      settings,
    );
  });

  it('refuses any report of changes without a proof, whatever its query and body are', async () => {
    const target = async () => Promise.resolve(undefined);
    const { rows, storage } = memoryStorage();
    const onChanges = vi.fn();
    const app = createApp({ publicUrl, returnTo: publicUrl, storage, keys: [randomBytes(32)], target, onChanges });
    await fc.assert(
      fc.property(fc.webQueryParameters(), fc.uint8Array(), async (query, bytes) => {
        const url = `${publicUrl}/changes?target=crm&${query}`;
        const got = await app.handle(new Request(url, { method: 'POST', body: bytes }), undefined);
        expect(got.status).toBe(401);
        expect(rows.size).toBe(0);
      }),
      settings,
    );
    expect(onChanges).not.toHaveBeenCalled();
  });
});
