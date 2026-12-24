// Runs the live suite once against a sandbox. The README names the environment variables it reads.
import { fileURLToPath } from 'node:url';
import { runLive, webhookReceiver } from '@gimble/server/testkit';
import { expect, test } from 'vitest';
import { freshsales } from '../../src/index.js';

const bundleAlias = process.env['GIMBLE_FRESHSALES_BUNDLE_ALIAS'] ?? '';
const apiKey = process.env['GIMBLE_FRESHSALES_API_KEY'] ?? '';
const seed = Number(process.env['GIMBLE_LIVE_SEED'] ?? String(Date.now() % 1_000_000));
const profile = process.env['GIMBLE_LIVE_PROFILE'] === 'hard' ? 'hard' : 'plain';
const fixtures =
  process.env['GIMBLE_LIVE_RECORD'] === '1' ? { fixtures: fileURLToPath(new URL('../fixtures', import.meta.url)) } : {};
const address = process.env['GIMBLE_LIVE_ADDRESS'] ?? '';

test('the live suite passes against the sandbox', async () => {
  expect(bundleAlias, 'Set GIMBLE_FRESHSALES_BUNDLE_ALIAS. The README says what it holds.').not.toBe('');
  expect(apiKey, 'Set GIMBLE_FRESHSALES_API_KEY. The README says what it holds.').not.toBe('');
  const report = await runLive({
    connector: freshsales,
    options: {},
    inputs: { bundleAlias, apiKey },
    seed,
    profile,
    ...fixtures,
    ...(address === '' ? {} : { receiver: await webhookReceiver({ address, port: 8766 }) }),
  });
  expect(report).toMatchObject({ ok: true, live: { passed: true } });
});
