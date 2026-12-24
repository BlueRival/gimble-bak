// What setup asks: nothing. The user picks the organization on Zoho's own consent page, from:
// https://www.zoho.com/crm/developer/docs/api/v8/multi-dc.html
import type { ConnectorSetup } from '@gimble/server/connector';

export const setup: ConnectorSetup = {
  inputs: () => [],
  plan: () => ({ ok: true, value: { kind: 'authorization_code', attributes: {} } }),
};
