import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';
import { noVendorName } from './no-vendor-name.mjs';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { ecmaVersion: 2025, sourceType: 'module' } });

const options = [{ names: ['HubSpot', 'Pipedrive'] }];
const named = (name) => ({ messageId: 'named', data: { name } });

tester.run('no-vendor-name', noVendorName, {
  valid: [
    { code: "const m = 'This CRM keeps one address on a company.';", options },
    { code: 'const HubSpotUser = { id: 1 };', options },
    { code: 'const hubspot = 1; // HubSpot keeps one address', options },
    { code: "const m = 'hubspot-api';", options },
    { code: "const m = 'HubSpot';", options: [{ names: [] }] },
  ],
  invalid: [
    { code: "const m = 'HubSpot keeps one address on a company.';", options, errors: [named('HubSpot')] },
    { code: 'const m = `A Pipedrive deal has ${n} contacts.`;', options, errors: [named('Pipedrive')] },
    { code: "fail('unsupported', 'Search by name only in Pipedrive.');", options, errors: [named('Pipedrive')] },
    { code: "const m = 'HubSpotX';", options, errors: [named('HubSpot')] },
  ],
});
