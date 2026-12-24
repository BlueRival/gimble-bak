// The writes of leads. A lead holds no name or contact points of its own: they live on the person it links to, and
// the company name on the organization. Written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (POST /leads: title required, "A lead always has to be
// linked to a person or an organization or both"; PATCH /leads/{id}: "Only properties included in the request will
// be updated. Send null to unset a property")
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (POST /persons, /organizations; PATCH /persons/{id},
// /organizations/{id})
import {
  type JsonObject,
  type Lead,
  type LeadCreate,
  type LeadUpdate,
  type RecordRef,
  RemoteId,
  type UpdateOptions,
} from '@gimble/server';
import { type CallContext, type Failure, type HttpRequest, type Outcome } from '@gimble/server/connector';
import { classify } from './classify.js';
import { linkedLead, vendorLead } from './lead-read.js';
import { personFields } from './map/contact.js';
import { leadCustomSent, leadOf } from './map/lead.js';
import { entry, filled, idPart, joinParts, type View } from './map/record.js';
import { oneOf, request, viewOf } from './records.js';
import { v1Request } from './v1.js';
import { OneLead, type VendorLead } from './vendor/lead.js';
import { Organization } from './vendor/organization.js';
import { Person } from './vendor/person.js';

const OnePerson = oneOf(Person);
const OneOrganization = oneOf(Organization);

/** The failure, naming the records made before it. */
const withPartial = (failed: Failure, made: readonly RecordRef[]): Failure =>
  made.length === 0 ? failed : { ...failed, error: { ...failed.error, partial: made } };

const posted = (sent: HttpRequest): HttpRequest => ({ ...sent, method: 'POST', retrySafe: false });

async function sendPerson(ctx: CallContext, sent: HttpRequest, body: JsonObject): Promise<Outcome<Person>> {
  const got = await ctx.http.json({ ...sent, body: { kind: 'json', value: body } }, OnePerson, classify);
  return got.ok ? { ok: true, value: got.value.value.data } : got;
}

async function sendOrganization(ctx: CallContext, sent: HttpRequest, body: JsonObject): Promise<Outcome<Organization>> {
  const got = await ctx.http.json({ ...sent, body: { kind: 'json', value: body } }, OneOrganization, classify);
  return got.ok ? { ok: true, value: got.value.value.data } : got;
}

async function sendLead(ctx: CallContext, sent: HttpRequest, body: JsonObject): Promise<Outcome<VendorLead>> {
  const got = await ctx.http.json({ ...sent, body: { kind: 'json', value: body } }, OneLead, classify);
  return got.ok ? { ok: true, value: got.value.value.data } : got;
}

/** The body of the person of a lead: its names and contact points, each name part empty when a new person has none. */
const personBody = ({ firstName, lastName, emails, phones }: LeadUpdate, creating: boolean): JsonObject =>
  personFields({
    ...(creating ? { firstName: '', lastName: '' } : {}),
    ...entry('firstName', firstName),
    ...entry('lastName', lastName),
    ...entry('emails', emails),
    ...entry('phones', phones),
  });

/** The parts of a write that are checked before any call: the owner and the custom fields of the lead. */
const leadPart = ({ ownerId, customFields }: LeadUpdate) =>
  joinParts({}, [idPart('ownerId', 'owner_id', ownerId), leadCustomSent(customFields)]);

const organizationRef = (organization: Organization): RecordRef => ({
  objectType: 'company',
  id: RemoteId.parse(String(organization.id)),
});

async function newOrganization(ctx: CallContext, name: string | undefined, owner: JsonObject) {
  if (name === undefined) return { ok: true, value: undefined } as const;
  return sendOrganization(ctx, posted(request(ctx, 'lead.create', 'organizations')), { name, ...owner });
}

const contactRef = (person: Person): RecordRef => ({ objectType: 'contact', id: RemoteId.parse(String(person.id)) });

interface Made {
  readonly person: Person;
  readonly organization: Organization | undefined;
  /** The owner and the custom fields of the lead. */
  readonly part: JsonObject;
}

/** Makes the lead, titled with the name given, linked to the person and the organization made for it. */
function newLead(ctx: CallContext, changes: LeadCreate, { person, organization, part }: Made) {
  const title = [changes.firstName, changes.lastName]
    .map(filled)
    .filter((given) => given !== undefined)
    .join(' ');
  const links = { person_id: person.id, ...entry('organization_id', organization?.id) };
  return sendLead(ctx, posted(v1Request(ctx, 'lead.create', 'leads')), { title, ...links, ...part });
}

/** Makes the organization, the person in it, then the lead linked to both. */
async function create(ctx: CallContext, changes: LeadCreate): Promise<Outcome<Lead>> {
  const view = await viewOf(ctx, 'lead');
  if (!view.ok) return view;
  const part = leadPart(changes);
  if (!part.ok) return part;
  const organization = await newOrganization(ctx, changes.companyName, entry('owner_id', part.value['owner_id']));
  if (!organization.ok) return organization;
  const made = organization.value === undefined ? [] : [organizationRef(organization.value)];
  const body = { ...personBody(changes, true), ...entry('owner_id', part.value['owner_id']) };
  const person = await newPerson(ctx, 'lead.create', { ...body, ...entry('org_id', organization.value?.id) });
  if (!person.ok) return withPartial(person, made);
  const linked = { person: person.value, organization: organization.value };
  const lead = await newLead(ctx, changes, { ...linked, part: part.value });
  if (!lead.ok) return withPartial(lead, [...made, contactRef(person.value)]);
  return { ok: true, value: leadOf(lead.value, linked, view.value) };
}

function newPerson(ctx: CallContext, operation: string, body: JsonObject) {
  return sendPerson(ctx, posted(request(ctx, operation, 'persons')), body);
}

/** The organization part of an update: its new name, or a new organization linked, or none linked. */
async function organizationStep(
  ctx: CallContext,
  current: VendorLead,
  { name, cleared }: { readonly name: string | undefined; readonly cleared: boolean },
): Promise<Outcome<JsonObject>> {
  if (name === undefined) return { ok: true, value: cleared ? { organization_id: null } : {} };
  const id = current.organization_id;
  const sent =
    id === null || id === undefined
      ? posted(request(ctx, 'lead.update', 'organizations'))
      : { ...request(ctx, 'lead.update', `organizations/${id}`), method: 'PATCH' as const };
  const got = await sendOrganization(ctx, sent, { name });
  if (!got.ok) return got;
  return { ok: true, value: id === null || id === undefined ? { organization_id: got.value.id } : {} };
}

/** The person part of an update: the person changed, or a new one made in the lead's organization and linked. */
async function personStep(
  ctx: CallContext,
  { current, organizationId }: { readonly current: VendorLead; readonly organizationId: number | null | undefined },
  changes: LeadUpdate,
): Promise<Outcome<JsonObject>> {
  const given = personBody(changes, false);
  if (Object.keys(given).length === 0) return { ok: true, value: {} };
  const id = current.person_id;
  if (id !== null && id !== undefined) {
    const got = await sendPerson(ctx, { ...request(ctx, 'lead.update', `persons/${id}`), method: 'PATCH' }, given);
    return got.ok ? { ok: true, value: {} } : got;
  }
  const body = { ...personBody(changes, true), ...entry('org_id', organizationId ?? undefined) };
  const made = await newPerson(ctx, 'lead.update', body);
  return made.ok ? { ok: true, value: { person_id: made.value.id } } : made;
}

/** Changes the organization, the person and the lead, each with its own part, and reads the lead back. */
async function update(
  ctx: CallContext,
  id: RemoteId,
  { changes, options }: { readonly changes: LeadUpdate; readonly options: UpdateOptions },
): Promise<Outcome<Lead>> {
  const current = await vendorLead(ctx, id);
  if (!current.ok) return current;
  const view = await viewOf(ctx, 'lead');
  if (!view.ok) return view;
  const part = leadPart(changes);
  if (!part.ok) return part;
  const cleared = options.clear?.includes('companyName') === true;
  const organization = await organizationStep(ctx, current.value, { name: changes.companyName, cleared });
  if (!organization.ok) return organization;
  const organizationId = organization.value['organization_id'];
  const where = {
    current: current.value,
    organizationId: typeof organizationId === 'number' ? organizationId : current.value.organization_id,
  };
  const person = await personStep(ctx, where, changes);
  if (!person.ok) return person;
  return patchLead(ctx, current.value, {
    body: { ...part.value, ...organization.value, ...person.value },
    view: view.value,
  });
}

async function patchLead(
  ctx: CallContext,
  current: VendorLead,
  { body, view }: { readonly body: JsonObject; readonly view: View },
): Promise<Outcome<Lead>> {
  if (Object.keys(body).length === 0) return linkedLead(ctx, current, view);
  const sent = { ...v1Request(ctx, 'lead.update', `leads/${current.id}`), method: 'PATCH' as const };
  const lead = await sendLead(ctx, sent, body);
  return lead.ok ? linkedLead(ctx, lead.value, view) : lead;
}

export const leadWrites = { create, update };
