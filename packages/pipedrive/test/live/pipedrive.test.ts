// Runs the live suite once against a sandbox. The README names the environment variables it reads.
import { fileURLToPath } from 'node:url';
import { runLive, webhookReceiver } from '@gimble/server/testkit';
import { expect, test } from 'vitest';
import { pipedrive } from '../../src/index.js';

const token = process.env['GIMBLE_PIPEDRIVE_TOKEN'] ?? '';
const seed = Number(process.env['GIMBLE_LIVE_SEED'] ?? String(Date.now() % 1_000_000));
const profile = process.env['GIMBLE_LIVE_PROFILE'] === 'hard' ? 'hard' : 'plain';
const fixtures =
  process.env['GIMBLE_LIVE_RECORD'] === '1' ? { fixtures: fileURLToPath(new URL('../fixtures', import.meta.url)) } : {};
const address = process.env['GIMBLE_LIVE_ADDRESS'] ?? '';

test('the live suite passes against the sandbox', async () => {
  expect(token, 'Set GIMBLE_PIPEDRIVE_TOKEN to the personal API token of a user in a Pipedrive sandbox.').not.toBe('');
  const report = await runLive({
    connector: pipedrive,
    options: {},
    inputs: { apiToken: token },
    seed,
    profile,
    ...fixtures,
    ...(address === '' ? {} : { receiver: await webhookReceiver({ address, port: 8766 }) }),
  });
  expect(report).toMatchObject({ ok: true, live: { passed: true } });
});
