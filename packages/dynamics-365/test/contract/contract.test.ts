import { fileURLToPath } from 'node:url';
import { type ContractReport, contractChecks, loadFixtures, runConnectorContract } from '@gimble/server/testkit';
import { expect, test } from 'vitest';
import { dynamics365 } from '../../src/index.js';

const fixtures = await loadFixtures(fileURLToPath(new URL('../fixtures', import.meta.url)));
const options = { clientId: 'client-1', clientSecret: 'secret-1' };

// One run of the suite, shared by the tests of its checks. The first test to ask pays for the run.
let ran: Promise<ContractReport> | undefined;
const report = () => (ran ??= runConnectorContract({ connector: dynamics365, options, fixtures }));

test.each(contractChecks)(
  'the Dynamics 365 Sales connector passes the %s check of the connector contract',
  async (check) => {
    const failed = (await report()).filter((result) => result.check === check && !result.passed);
    expect(failed).toEqual([]);
  },
);
