// What setup asks. A token is for one environment, which the sign-in has to name, from:
// https://learn.microsoft.com/en-us/power-apps/developer/data-platform/authenticate-oauth
import { type ConnectorSetup, fail } from '@gimble/server/connector';
import { environmentOf } from './api.js';

const environmentUrl = {
  key: 'environmentUrl',
  label: 'Dynamics 365 address',
  help: 'The address in the browser when Dynamics 365 Sales is open, such as https://example.crm.dynamics.com.',
  type: 'url',
  required: true,
} as const;

export const setup: ConnectorSetup = {
  inputs: () => [environmentUrl],
  plan: (values) => {
    const found = environmentOf(values[environmentUrl.key] ?? '');
    if (found === undefined) {
      const message = 'Enter an address that ends in dynamics.com, such as https://example.crm.dynamics.com.';
      return fail('validation_failed', message, { issues: [{ path: environmentUrl.key, message }] });
    }
    return { ok: true, value: { kind: 'authorization_code', attributes: { environmentUrl: found } } };
  },
};
