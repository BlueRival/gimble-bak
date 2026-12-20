import { objectSchemas } from '../contract/objects.js';
import type { Outcome } from '../contract/outcome.js';
import type { FieldDefinition } from '../model/fields.js';
import { type Capabilities, type ObjectCapabilities, ObjectType } from '../model/operations.js';
import type { Result } from '../model/result.js';
import type { Crm, FieldsApi } from './api.js';
import type { Handle } from './call.js';
import { unsupportedOperation } from './checks.js';
import { aborted } from './http.js';
import { createLeadApi } from './lead-api.js';
import { createObjectApi } from './object-api.js';
import { specOf } from './plans.js';
import { finish } from './report.js';
import type { Session } from './session.js';
import { capabilitiesOf } from './support.js';

async function listFields({ facts }: Session, objectType: ObjectType): Promise<Outcome<readonly FieldDefinition[]>> {
  const features = await facts.features.get('all');
  if (!features.ok) return features;
  return features.value[objectType] === undefined ? unsupportedOperation : facts.definitions.get(objectType);
}

/** Finds out what works on the connection. The fields of all objects are looked up at the same time. */
async function readCapabilities({ current, facts }: Session): Promise<Outcome<Capabilities>> {
  const features = await facts.features.get('all');
  if (!features.ok) return features;
  const supported = ObjectType.options.flatMap((objectType) => {
    const own = features.value[objectType];
    return own === undefined ? [] : [{ objectType, own }];
  });
  const found = await Promise.all(
    supported.map(async ({ objectType, own }) => ({
      objectType,
      own,
      definitions: await facts.definitions.get(objectType),
    })),
  );
  const objects: Partial<Record<ObjectType, ObjectCapabilities>> = {};
  for (const { objectType, own, definitions } of found) {
    if (!definitions.ok) return definitions;
    objects[objectType] = capabilitiesOf(current.objects[objectType], own, definitions.value);
  }
  return { ok: true, value: { objects } };
}

/** Runs something that is not about one record. */
async function run<T>(
  { env, origin, session }: Handle,
  operation: string,
  work: (session: Session) => Promise<Outcome<T>>,
): Promise<Result<T>> {
  const open = session();
  return finish({ env, origin, operation }, open === undefined ? aborted : await work(open));
}

/** Where each object's schemas and handler are. */
const specs = {
  user: specOf('user', objectSchemas.user, ({ objects }) => objects.user),
  company: specOf('company', objectSchemas.company, ({ objects }) => objects.company),
  contact: specOf('contact', objectSchemas.contact, ({ objects }) => objects.contact),
  deal: specOf('deal', objectSchemas.deal, ({ objects }) => objects.deal),
  pipeline: specOf('pipeline', objectSchemas.pipeline, ({ objects }) => objects.pipeline),
  task: specOf('task', objectSchemas.task, ({ objects }) => objects.task),
  call: specOf('call', objectSchemas.call, ({ objects }) => objects.call),
  meeting: specOf('meeting', objectSchemas.meeting, ({ objects }) => objects.meeting),
  note: specOf('note', objectSchemas.note, ({ objects }) => objects.note),
  email: specOf('email', objectSchemas.email, ({ objects }) => objects.email),
};

/** The handle that the application gets. It drops the session when it is closed. */
export function createCrm(opened: Session): Crm {
  let session: Session | undefined = opened;
  let closed: Promise<void> | undefined;
  const handle: Handle = { env: opened.env, origin: opened.origin(opened.versionName), session: () => session };
  const fields: FieldsApi = {
    list: (objectType) => run(handle, 'fields.list', (open) => listFields(open, objectType)),
    refresh: (objectType) => session?.facts.definitions.drop(objectType),
  };
  return {
    users: createObjectApi(handle, specs.user),
    companies: createObjectApi(handle, specs.company),
    contacts: createObjectApi(handle, specs.contact),
    leads: createLeadApi(handle),
    deals: createObjectApi(handle, specs.deal),
    pipelines: createObjectApi(handle, specs.pipeline),
    tasks: createObjectApi(handle, specs.task),
    calls: createObjectApi(handle, specs.call),
    meetings: createObjectApi(handle, specs.meeting),
    notes: createObjectApi(handle, specs.note),
    emails: createObjectApi(handle, specs.email),
    fields,
    capabilities: () => run(handle, 'capabilities', readCapabilities),
    limits: () => run(handle, 'limits', (open) => Promise.resolve({ ok: true, value: open.quotas() })),
    close: () => {
      closed ??= opened.close();
      session = undefined;
      return closed;
    },
  };
}
