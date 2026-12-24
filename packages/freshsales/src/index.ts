import { type Connector, UsageError } from '@gimble/server/connector';
import { API_VERSION } from './api.js';
import { auth } from './auth.js';
import { changes } from './changes.js';
import { companies, companyFeatures } from './company.js';
import { contactFeatures, contacts } from './contact.js';
import { dealFeatures, deals } from './deal.js';
import { taskFeatures, tasks } from './task.js';
import { meetingFeatures, meetings } from './meeting.js';
import { noteFeatures, notes } from './note.js';
import { fields } from './fields.js';
import { manifest } from './manifest.js';
import { Options } from './options.js';
import { pipelineFeatures, pipelines } from './pipeline.js';
import { setup } from './setup.js';
import { userFeatures, users } from './user.js';

export { Options } from './options.js';

const version = {
  features: {
    user: userFeatures,
    company: companyFeatures,
    contact: contactFeatures,
    deal: dealFeatures,
    task: taskFeatures,
    meeting: meetingFeatures,
    note: noteFeatures,
    pipeline: pipelineFeatures,
  },
  objects: {
    user: users,
    company: companies,
    contact: contacts,
    deal: deals,
    pipeline: pipelines,
    task: tasks,
    meeting: meetings,
    note: notes,
  },
  fields,
};

/** The Freshsales connector. Its options are `Options`. */
export const freshsales: Connector = {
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
      auth,
      versions: { [API_VERSION]: version },
      defaultVersion: options.defaultVersion ?? API_VERSION,
      changes,
    };
  },
};
