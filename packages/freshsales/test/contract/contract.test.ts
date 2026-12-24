import { fileURLToPath } from 'node:url';
import { type ContractReport, contractChecks, loadFixtures, runConnectorContract } from '@gimble/server/testkit';
import { expect, test } from 'vitest';
import { freshsales } from '../../src/index.js';

const fixtures = await loadFixtures(fileURLToPath(new URL('../fixtures', import.meta.url)));
const options = {};

// One run of the suite, shared by the tests of its checks. The first test to ask pays for the run.
let ran: Promise<ContractReport> | undefined;
const report = () => (ran ??= runConnectorContract({ connector: freshsales, options, fixtures }));

test.each(contractChecks)('the Freshsales connector passes the %s check of the connector contract', async (check) => {
  const failed = (await report()).filter((result) => result.check === check && !result.passed);
  expect(failed).toEqual([]);
});
