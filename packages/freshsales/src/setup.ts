// What setup asks, from this section of https://developers.freshworks.com/crm/api/:
// #authentication (the bundle alias and the API key, both under Profile Settings, API Settings)
import { type ConnectorSetup, fail } from '@gimble/server/connector';
import { bundleAliasOf } from './api.js';

const bundleAlias = {
  key: 'bundleAlias',
  label: 'Bundle alias',
  help: 'Shown below the API key in Freshsales, such as example.myfreshworks.com.',
  type: 'text',
  required: true,
} as const;

const apiKey = {
  key: 'apiKey',
  label: 'API key',
  help: 'In Freshsales, click your profile picture, then Profile Settings, then the API Settings tab.',
  type: 'secret',
  required: true,
} as const;

const refuse = (path: string, message: string) => fail('validation_failed', message, { issues: [{ path, message }] });

export const setup: ConnectorSetup = {
  inputs: () => [bundleAlias, apiKey],
  plan: (values) => {
    const key = values[apiKey.key]?.trim() ?? '';
    const found = bundleAliasOf(values[bundleAlias.key] ?? '');
    if (found === undefined) {
      return refuse(bundleAlias.key, 'Enter the bundle alias, such as example.myfreshworks.com.');
    }
    if (key === '') return refuse(apiKey.key, 'Enter the API key.');
    return { ok: true, value: { kind: 'api_key', apiKey: key, attributes: { bundleAlias: found } } };
  },
};
