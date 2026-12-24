import { objectSchemas } from '../contract/objects.js';
import type { Outcome } from '../contract/outcome.js';
import { LeadConvert, LeadConvertResult } from '../model/people.js';
import type { LeadApi } from './api.js';
import { type Handle, type Plan, runCall } from './call.js';
import { checkConvert } from './checks.js';
import { createObjectApi } from './object-api.js';
import { received } from './output.js';
import { checkPlace, readId, readInput, specOf } from './plans.js';

const spec = specOf('lead', objectSchemas.lead, ({ objects }) => objects.lead);
const { objectType, handler } = spec;

function planConvert(versionName: string, lead: string, given: object): Outcome<Plan<LeadConvertResult>> {
  const id = readId(lead);
  if (!id.ok) return id;
  const input = readInput(given, LeadConvert);
  if (!input.ok) return input;
  const plan: Plan<LeadConvertResult> = {
    versionName,
    check: (capabilities) => checkConvert(capabilities, input.value),
    checkPipelines: checkPlace(input.value.deal ?? {}, 'create', 'deal.'),
    send: (version, ctx, site) =>
      handler(version)
        ?.convert?.(ctx, id.value, input.value)
        .then((outcome) => received(site, LeadConvertResult, outcome)),
  };
  return { ok: true, value: plan };
}

/** The operations of leads on one connection. */
export function createLeadApi(handle: Handle): LeadApi {
  return {
    ...createObjectApi(handle, spec),
    convert: (id, input) =>
      runCall(handle, { objectType, operation: 'convert', handler }, ({ versionName }) =>
        planConvert(versionName, id, input),
      ),
  };
}
