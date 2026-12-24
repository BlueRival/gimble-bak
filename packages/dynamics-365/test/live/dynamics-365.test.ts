// Runs the live suite once against a sandbox. The README names the environment variables it reads.
import { fileURLToPath } from 'node:url';
import { browserSignIn, runLive, webhookReceiver } from '@gimble/server/testkit';
import { expect, test } from 'vitest';
import { dynamics365 } from '../../src/index.js';

const clientId = process.env['GIMBLE_DYNAMICS_CLIENT_ID'] ?? '';
const clientSecret = process.env['GIMBLE_DYNAMICS_CLIENT_SECRET'] ?? '';
const environmentUrl = process.env['GIMBLE_DYNAMICS_ENVIRONMENT_URL'] ?? '';
const seed = Number(process.env['GIMBLE_LIVE_SEED'] ?? String(Date.now() % 1_000_000));
const profile = process.env['GIMBLE_LIVE_PROFILE'] === 'hard' ? 'hard' : 'plain';
const fixtures =
  process.env['GIMBLE_LIVE_RECORD'] === '1' ? { fixtures: fileURLToPath(new URL('../fixtures', import.meta.url)) } : {};
const address = process.env['GIMBLE_LIVE_ADDRESS'] ?? '';

test('the live suite passes against the sandbox', async () => {
  expect(clientId, 'Set GIMBLE_DYNAMICS_CLIENT_ID. The README says what it holds.').not.toBe('');
  expect(clientSecret, 'Set GIMBLE_DYNAMICS_CLIENT_SECRET. The README says what it holds.').not.toBe('');
  expect(environmentUrl, 'Set GIMBLE_DYNAMICS_ENVIRONMENT_URL. The README says what it holds.').not.toBe('');
  const report = await runLive({
    connector: dynamics365,
    options: { clientId, clientSecret },
    inputs: { environmentUrl },
    seed,
    profile,
    signIn: await browserSignIn({ port: 8765 }),
    ...fixtures,
    ...(address === '' ? {} : { receiver: await webhookReceiver({ address, port: 8766 }) }),
  });
  expect(report).toMatchObject({ ok: true, live: { passed: true } });
});
