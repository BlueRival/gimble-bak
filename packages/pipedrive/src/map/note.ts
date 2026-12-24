// The mapping of notes, written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /notes/{id}: content "The content of the note in HTML
// format", user_id "The ID of the note creator"; POST /notes: content required, and one of lead_id, deal_id, person_id
// and org_id; user_id "Only an admin can change the author"; PUT /notes/{id})
import { type JsonObject, type Note, type NoteCreate, type NoteUpdate, type RecordRef, RemoteId } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { VendorNote } from '../vendor/note.js';
import { entry, filled, idPart, invalid, joinParts, type Part, remoteIdOf } from './record.js';
import { v1Instant } from './time.js';

/** The contact, company, deal and lead of a note. */
function linksOf(note: VendorNote): readonly RecordRef[] {
  const refs: readonly (readonly [RecordRef['objectType'], string | undefined])[] = [
    ['contact', remoteIdOf(note.person_id)],
    ['company', remoteIdOf(note.org_id)],
    ['deal', remoteIdOf(note.deal_id)],
    ['lead', filled(note.lead_id)],
  ];
  return refs.flatMap(([objectType, id]) => (id === undefined ? [] : [{ objectType, id: RemoteId.parse(id) }]));
}

export function noteOf(note: VendorNote): Note {
  return {
    id: RemoteId.parse(String(note.id)),
    ...entry('createdAt', v1Instant(note.add_time)),
    ...entry('updatedAt', v1Instant(note.update_time)),
    customFields: {},
    ...entry('bodyHtml', filled(note.content)),
    ...entry('ownerId', remoteIdOf(note.user_id)),
    links: linksOf(note),
  };
}

const linkKeys = { contact: 'person_id', company: 'org_id', deal: 'deal_id' } as const;

/** The link fields to send. Core keeps the links to at most one of each kind and to the kinds a note takes. */
function linksSent(links: readonly RecordRef[] | undefined): readonly Part[] {
  return (links ?? []).map(({ objectType, id }, index): Part => {
    if (objectType === 'lead') return { ok: true, value: { lead_id: id } };
    if (objectType === 'contact' || objectType === 'company' || objectType === 'deal') {
      return idPart(`links.${String(index)}`, linkKeys[objectType], id);
    }
    return invalid(`links.${String(index)}`, 'A note links only to a contact, a company, a deal or a lead.');
  });
}

/** The body of a create or an update. Links are written only on create. */
export function noteSent(changes: NoteCreate | NoteUpdate): Outcome<JsonObject> {
  return joinParts({}, [
    { ok: true, value: entry('content', changes.bodyHtml) },
    idPart('ownerId', 'user_id', changes.ownerId),
    ...linksSent(changes.links),
  ]);
}
