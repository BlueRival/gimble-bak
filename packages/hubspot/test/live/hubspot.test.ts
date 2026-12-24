// Runs the live suite once against a sandbox. The README names the environment variables it reads.
import { fileURLToPath } from 'node:url';
import { runLive } from '@gimble/server/testkit';
import { expect, test } from 'vitest';
import { hubspot } from '../../src/index.js';

const token = process.env['GIMBLE_HUBSPOT_TOKEN'] ?? '';
const seed = Number(process.env['GIMBLE_LIVE_SEED'] ?? String(Date.now() % 1_000_000));
const profile = process.env['GIMBLE_LIVE_PROFILE'] === 'hard' ? 'hard' : 'plain';
const fixtures =
  process.env['GIMBLE_LIVE_RECORD'] === '1' ? { fixtures: fileURLToPath(new URL('../fixtures', import.meta.url)) } : {};

test('the live suite passes against the sandbox', async () => {
  expect(token, 'Set GIMBLE_HUBSPOT_TOKEN to a service key of a HubSpot test account.').not.toBe('');
  const report = await runLive({
    connector: hubspot,
    options: {},
    inputs: { accessToken: token },
    seed,
    profile,
    ...fixtures,
  });
  expect(report).toMatchObject({ ok: true, live: { passed: true } });
});
