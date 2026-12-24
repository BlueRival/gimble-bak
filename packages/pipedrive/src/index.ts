import { type Connector, UsageError } from '@gimble/server/connector';
import { callFeatures, calls, meetingFeatures, meetings, taskFeatures, tasks } from './activity.js';
import { API_VERSION } from './api.js';
import { authFor } from './auth.js';
import { changes } from './changes.js';
import { companies, companyFeatures } from './company.js';
import { contactFeatures, contacts } from './contact.js';
import { dealFeatures, deals } from './deal.js';
import { fields } from './fields.js';
import { leadFeatures, leads } from './lead.js';
import { manifest } from './manifest.js';
import { narrow } from './narrow.js';
import { noteFeatures, notes } from './note.js';
import { pipelineFeatures, pipelines } from './pipeline.js';
import { Options } from './options.js';
import { setupFor } from './setup.js';
import { userFeatures, users } from './user.js';

export { Options } from './options.js';

const version = {
  features: {
    user: userFeatures,
    company: companyFeatures,
    contact: contactFeatures,
    deal: dealFeatures,
    lead: leadFeatures,
    pipeline: pipelineFeatures,
    task: taskFeatures,
    call: callFeatures,
    meeting: meetingFeatures,
    note: noteFeatures,
  },
  objects: {
    user: users,
    company: companies,
    contact: contacts,
    deal: deals,
    lead: leads,
    pipeline: pipelines,
    task: tasks,
    call: calls,
    meeting: meetings,
    note: notes,
  },
  fields,
  narrow,
};

/** The Pipedrive connector. Its options are `Options`. */
export const pipedrive: Connector = {
  manifest,
  configure: (given) => {
    const parsed = Options.safeParse(given);
    if (!parsed.success) {
      const problems = parsed.error.issues.map(({ path, message }) => `${path.join('.') || 'options'}: ${message}`);
      throw new UsageError(`The connector options are not valid. ${problems.join(' ')}`);
    }
    const options = parsed.data;
    return {
      setup: setupFor(options),
      auth: authFor(options),
      versions: { [API_VERSION]: version },
      defaultVersion: options.defaultVersion ?? API_VERSION,
      changes,
    };
  },
};
