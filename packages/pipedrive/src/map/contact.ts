// How Pipedrive persons become unified contacts and back, written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST, PATCH /persons/{id}: the fields; POST: "send
// both first_name and last_name", either "can be an empty string"; PATCH: "a part you leave out keeps its current
// value"; postal_address, birthday and job_title need contact sync, "otherwise the request returns 403")
import {
  type Contact,
  type ContactUpdate,
  type EmailAddress,
  type JsonObject,
  LocalDate,
  type PhoneNumber,
  RemoteId,
} from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { ContactPoint, Person } from '../vendor/person.js';
import type { UnifiedFields } from './fields.js';
import {
  addressOf,
  clearedSent,
  customSent,
  entry,
  filled,
  idPart,
  joinParts,
  readCustom,
  remoteIdOf,
  type View,
} from './record.js';
import { v2Instant } from './time.js';

/** The person fields that back unified fields, by field code. */
export const contactUnified: UnifiedFields = {
  id: 'id',
  name: 'name',
  first_name: 'firstName',
  last_name: 'lastName',
  job_title: 'title',
  owner_id: 'ownerId',
  org_id: 'companyId',
  birthday: 'birthday',
  email: 'emails',
  phone: 'phones',
  postal_address: 'addresses',
  add_time: 'createdAt',
  update_time: 'updatedAt',
};

/** The labels the docs name, read as unified kinds. Any other label reads as `other`. */
const emailKinds: Readonly<Record<string, EmailAddress['kind']>> = { work: 'work', home: 'personal' };
const phoneKinds: Readonly<Record<string, PhoneNumber['kind']>> = { work: 'work', home: 'home' };

/** The label of a kind: the one the docs name for it, or none. */
const labelOf = (kinds: Readonly<Record<string, string>>, kind: string) =>
  entry('label', Object.entries(kinds).find(([, given]) => given === kind)?.[0]);

/** The filled points, with only the first one marked primary kept primary. */
function pointsOf(points: readonly ContactPoint[] | null | undefined) {
  const kept = (points ?? []).flatMap(({ value, primary, label }) => {
    const text = filled(value);
    return text === undefined ? [] : [{ text: text.trim(), primary: primary === true, label: label ?? '' }];
  });
  const first = kept.findIndex(({ primary }) => primary);
  return kept.map((point, index) => ({ ...point, primary: index === first }));
}

const emailsOf = (points: Person['emails']): readonly EmailAddress[] =>
  pointsOf(points).map(({ text, primary, label }) => ({ address: text, kind: emailKinds[label] ?? 'other', primary }));

const phonesOf = (points: Person['phones']): readonly PhoneNumber[] =>
  pointsOf(points).map(({ text, primary, label }) => ({ number: text, kind: phoneKinds[label] ?? 'other', primary }));

const nameOf = ({ name, first_name: first, last_name: last }: Person) =>
  filled(name) ?? [filled(first), filled(last)].filter((part) => part !== undefined).join(' ');

export function contactOf(person: Person, view: View): Contact {
  const { id, owner_id: owner, org_id: company, birthday } = person;
  return {
    id: RemoteId.parse(String(id)),
    ...entry('createdAt', v2Instant(person.add_time)),
    ...entry('updatedAt', v2Instant(person.update_time)),
    customFields: readCustom(person, view),
    name: nameOf(person),
    ...entry('firstName', filled(person.first_name)),
    ...entry('lastName', filled(person.last_name)),
    ...entry('title', filled(person.job_title)),
    ...entry('ownerId', remoteIdOf(owner)),
    ...entry('companyId', remoteIdOf(company)),
    ...entry('birthday', LocalDate.safeParse(birthday).data),
    emails: emailsOf(person.emails),
    phones: phonesOf(person.phones),
    addresses: addressOf('mailing', person.postal_address),
    status: 'active',
  };
}

/** The names and contact points of a person as Pipedrive takes them. Building them cannot fail. */
export function personFields({ firstName, lastName, emails, phones }: ContactUpdate): JsonObject {
  return {
    ...entry('first_name', firstName),
    ...entry('last_name', lastName),
    ...entry(
      'emails',
      emails?.map((email) => ({ value: email.address, primary: email.primary, ...labelOf(emailKinds, email.kind) })),
    ),
    ...entry(
      'phones',
      phones?.map((phone) => ({ value: phone.number, primary: phone.primary, ...labelOf(phoneKinds, phone.kind) })),
    ),
  };
}

/** The body of an update of a person. A name part left out keeps its current value. */
export function personSent(changes: ContactUpdate, _view: View, clear: readonly string[]): Outcome<JsonObject> {
  return joinParts(clearedSent(contactUnified, clear), [
    { ok: true, value: personFields(changes) },
    idPart('ownerId', 'owner_id', changes.ownerId),
    idPart('companyId', 'org_id', changes.companyId),
    customSent(changes.customFields),
  ]);
}

/** The body of a create of a person. Pipedrive takes the name parts only together, so a missing one is sent empty. */
export function newPersonSent(changes: ContactUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  return personSent({ firstName: '', lastName: '', ...changes }, view, clear);
}
