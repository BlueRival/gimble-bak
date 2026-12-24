// What setup asks, from:
// https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/account-service-keys
// https://developers.hubspot.com/docs/apps/legacy-apps/private-apps/overview
import type { ConnectorSetup } from '@gimble/server/connector';
import { fail } from '@gimble/server/connector';
import type { Options } from './options.js';

const accessToken = {
  key: 'accessToken',
  label: 'Access token',
  help: 'A service key of the HubSpot account, or the access token of a private app.',
  type: 'secret',
  required: true,
} as const;

/** OAuth asks nothing before sign-in. Without the app's client id, setup asks for a service key. */
export function setupFor(options: Options): ConnectorSetup {
  if (options.clientId !== undefined) {
    return { inputs: () => [], plan: () => ({ ok: true, value: { kind: 'authorization_code', attributes: {} } }) };
  }
  return {
    inputs: () => [accessToken],
    plan: (values) => {
      const apiKey = values['accessToken']?.trim() ?? '';
      if (apiKey === '') {
        const issues = [{ path: 'accessToken', message: 'Enter the access token.' }];
        return fail('validation_failed', 'The access token is missing.', { issues });
      }
      return { ok: true, value: { kind: 'api_key', apiKey, attributes: {} } };
    },
  };
}
