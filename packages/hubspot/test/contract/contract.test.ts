import { fileURLToPath } from 'node:url';
import { loadFixtures, runConnectorContract } from '@gimble/testkit';
import { expect, test } from 'vitest';
import { hubspot } from '../../src/index.js';

const fixtures = await loadFixtures(fileURLToPath(new URL('../fixtures', import.meta.url)));
const options = { clientId: 'client-1', clientSecret: 'secret-1' };

test('the HubSpot connector passes every check of the connector contract', async () => {
  const report = await runConnectorContract({ connector: hubspot, options, fixtures });
  expect(report.filter(({ passed }) => !passed)).toEqual([]);
});
