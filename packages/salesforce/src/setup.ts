import type { ConnectorSetup } from '@gimble/server/connector';

/** Sign-in asks nothing first: the user signs in at Salesforce and picks nothing, since a grant reaches one org. */
export const setup: ConnectorSetup = {
  inputs: () => [],
  plan: () => ({ ok: true, value: { kind: 'authorization_code', attributes: {} } }),
};
