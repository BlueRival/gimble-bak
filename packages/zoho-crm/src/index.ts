import { type Connector, UsageError } from '@gimble/server/connector';
import { API_VERSION } from './api.js';
import { authFor } from './auth.js';
import { callFeatures, calls } from './call.js';
import { changes } from './changes.js';
import { companies, companyFeatures } from './company.js';
import { contactFeatures, contacts } from './contact.js';
import { dealFeatures, deals } from './deal.js';
import { fields } from './fields.js';
import { leadFeatures, leads } from './lead.js';
import { manifest } from './manifest.js';
import { meetingFeatures, meetings } from './meeting.js';
import { noteFeatures, notes } from './note.js';
import { pipelineFeatures, pipelines } from './pipeline.js';
import { Options } from './options.js';
import { setup } from './setup.js';
import { taskFeatures, tasks } from './task.js';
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
};

/** The Zoho CRM connector. Its options are `Options`. */
export const zohoCrm: Connector = {
  manifest,
  configure: (given) => {
    const parsed = Options.safeParse(given);
    if (!parsed.success) {
      const problems = parsed.error.issues.map(({ path, message }) => `${path.join('.') || 'options'}: ${message}`);
      throw new UsageError(`The connector options are not valid. ${problems.join(' ')}`);
    }
    const options = parsed.data;
    return {
      setup,
      auth: authFor(options),
      versions: { [API_VERSION]: version },
      defaultVersion: options.defaultVersion ?? API_VERSION,
      changes,
    };
  },
};
