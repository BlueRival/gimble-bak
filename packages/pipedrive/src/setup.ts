// What setup asks, from:
// https://pipedrive.readme.io/docs/core-api-concepts-authentication
import type { ConnectorSetup } from '@gimble/server/connector';
import { fail } from '@gimble/server/connector';
import type { Options } from './options.js';

const apiToken = {
  key: 'apiToken',
  label: 'API token',
  help: 'The personal API token of a Pipedrive user, from Personal preferences, API.',
  type: 'secret',
  required: true,
} as const;

/** OAuth asks nothing before sign-in. Without the app's client id, setup asks for a personal API token. */
export function setupFor(options: Options): ConnectorSetup {
  if (options.clientId !== undefined) {
    return { inputs: () => [], plan: () => ({ ok: true, value: { kind: 'authorization_code', attributes: {} } }) };
  }
  return {
    inputs: () => [apiToken],
    plan: (values) => {
      const apiKey = values['apiToken']?.trim() ?? '';
      if (apiKey === '') {
        const issues = [{ path: 'apiToken', message: 'Enter the API token.' }];
        return fail('validation_failed', 'The API token is missing.', { issues });
      }
      return { ok: true, value: { kind: 'api_key', apiKey, attributes: {} } };
    },
  };
}
