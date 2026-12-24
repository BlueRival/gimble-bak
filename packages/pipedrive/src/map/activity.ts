// What the mappings of tasks, calls and meetings share: Pipedrive keeps all three as activities. Written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST, PATCH /activities/{id}: type "the key_string
// of an active activity type", for example call or meeting; person_id is set through participants, "a primary
// participant (primary: true) sets person_id"; due_time "in H:MM or HH:MM format (24-hour)"; duration "in H:MM
// format"; note)
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /activities: due_time "The due time of the activity in
// UTC")
import { type CustomFieldWrite, Instant, type JsonObject, LocalDate, type RecordRef, RemoteId } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { VendorActivity } from '../vendor/activity.js';
import type { UnifiedFields } from './fields.js';
import { customSent, entry, filled, idPart, invalid, joinParts, type Part, readCustom, remoteIdOf } from './record.js';
import type { View } from './record.js';
import { v2Instant } from './time.js';
import { idSent } from './values.js';

/** What a write needs besides the changes: the fields to empty, and for an update the activity as it is. */
export interface Edit<Unified> {
  readonly clear: readonly string[];
  readonly current?: Unified;
}

/** The kinds of unified record an activity can be. */
export type ActivityKind = 'task' | 'call' | 'meeting';

/** The unified kind of a Pipedrive activity type: calls and meetings are their own, every other type is a task. */
export function kindOf(type: string | null | undefined): ActivityKind {
  return type === 'call' || type === 'meeting' ? type : 'task';
}

/** The activity fields a clear empties on every kind, by field code. */
export const activityCleared: UnifiedFields = { note: 'body' };

/** The activity fields that back unified fields on every kind, by field code. */
export const activityUnified: UnifiedFields = {
  ...activityCleared,
  id: 'id',
  subject: 'subject',
  owner_id: 'ownerId',
  add_time: 'createdAt',
  update_time: 'updatedAt',
  participants: 'links',
  person_id: 'links',
  org_id: 'links',
  deal_id: 'links',
  lead_id: 'links',
};

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;

/** The contacts, then the company, deal and lead of an activity. */
function linksOf(activity: VendorActivity): readonly RecordRef[] {
  const people = activity.participants?.map(({ person_id: person }) => person) ?? [];
  const contacts = people.length > 0 ? people : [activity.person_id];
  const refs: readonly (readonly [RecordRef['objectType'], string | undefined])[] = [
    ...contacts.map((person) => ['contact', remoteIdOf(person)] as const),
    ['company', remoteIdOf(activity.org_id)],
    ['deal', remoteIdOf(activity.deal_id)],
    ['lead', filled(activity.lead_id)],
  ];
  return refs.flatMap(([objectType, id]) => (id === undefined ? [] : [{ objectType, id: RemoteId.parse(id) }]));
}

/** The fields every kind of activity reads the same way. */
export function baseOf(activity: VendorActivity, view: View) {
  return {
    id: RemoteId.parse(String(activity.id)),
    ...entry('createdAt', v2Instant(activity.add_time)),
    ...entry('updatedAt', v2Instant(activity.update_time)),
    customFields: readCustom(activity, view),
    ...entry('subject', filled(activity.subject)),
    ...entry('body', filled(activity.note)),
    ...entry('ownerId', remoteIdOf(activity.owner_id)),
    links: linksOf(activity),
  };
}

const dateOf = (value: string | null | undefined) => LocalDate.safeParse(value?.slice(0, 10)).data;
const clock = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

/** The milliseconds in a Pipedrive time of day or duration, such as `15:00:00` or `1:30`. */
export function clockMs(value: string | null | undefined): number | undefined {
  const parts = clock.exec(value ?? '');
  if (parts === null) return undefined;
  const [hours = 0, minutes = 0, seconds = 0] = [parts[1], parts[2], parts[3] ?? '0'].map(Number);
  return (hours * 3600 + minutes * 60 + seconds) * 1000;
}

/** The moment of a date and a time in UTC, midnight UTC when there is no time, absent when there is no date. */
export function momentOf(day: string | null | undefined, time: string | null | undefined): number | undefined {
  const date = dateOf(day);
  return date === undefined ? undefined : Date.parse(`${date}T00:00:00Z`) + (clockMs(time) ?? 0);
}

export const instantAt = (ms: number) => Instant.parse(new Date(ms).toISOString().replace('.000Z', 'Z'));

/** When an activity is due, or else when it was added. */
export function startOf(activity: VendorActivity): number {
  return momentOf(activity.due_date, activity.due_time) ?? Date.parse(activity.add_time);
}

const twoDigits = (value: number) => String(value).padStart(2, '0');

/** A whole number of minutes in Pipedrive's `H:MM`. */
const hoursAndMinutes = (minutes: number) => `${String(Math.floor(minutes / 60))}:${twoDigits(minutes % 60)}`;

/** The date and the time in UTC to send for a moment. Core has refused a moment off the minute (timePrecision). */
export function momentSent(ms: number): Part {
  const minutes = Math.floor((ms % dayMs) / minuteMs);
  const time = `${twoDigits(Math.floor(minutes / 60))}:${twoDigits(minutes % 60)}`;
  return { ok: true, value: { due_date: new Date(ms).toISOString().slice(0, 10), due_time: time } };
}

/** The longest duration a sandbox took, 9999:59, on 2026-12-24. It refused 10000:00. */
const longestMs = (10_000 * 60 - 1) * minuteMs;

/** The duration to send for a length of time, or why Pipedrive cannot keep it. */
export function durationSent(path: string, ms: number): Part {
  if (ms < 0) return invalid(path, 'The end is before the start. Send an end at or after the start.');
  if (ms % minuteMs !== 0) return invalid(path, 'This CRM keeps durations in whole minutes. Send whole minutes.');
  if (ms > longestMs) return invalid(path, 'This CRM keeps at most 9999 hours and 59 minutes. Send less.');
  return { ok: true, value: { duration: hoursAndMinutes(ms / minuteMs) } };
}

const linkKeys = { company: 'org_id', deal: 'deal_id', lead: 'lead_id' } as const;

/** The participants to send for the contacts among the links. */
function participantsSent(links: readonly RecordRef[]): Part {
  const participants: JsonObject[] = [];
  for (const [index, { objectType, id }] of links.entries()) {
    if (objectType !== 'contact') continue;
    const sent = idSent(id);
    if (!sent.ok) return invalid(`links.${String(index)}`, sent.message);
    participants.push({ person_id: sent.value, primary: participants.length === 0 });
  }
  return { ok: true, value: { participants } };
}

/** The links to send: the whole set, so the kinds of link not given are emptied. Core enforces at most one of each. */
function linksSent(links: readonly RecordRef[] | undefined): readonly Part[] {
  if (links === undefined) return [];
  const empty: JsonObject = { deal_id: null, lead_id: null, org_id: null };
  const sent = links.map(({ objectType, id }, index): Part => {
    if (objectType === 'lead') return { ok: true, value: { lead_id: id } };
    if (objectType === 'company' || objectType === 'deal') {
      return idPart(`links.${String(index)}`, linkKeys[objectType], id);
    }
    return { ok: true, value: {} };
  });
  return [{ ok: true, value: empty }, participantsSent(links), ...sent];
}

/** The fields every kind of activity writes the same way. */
interface BaseChanges {
  readonly subject?: string;
  readonly body?: string;
  readonly ownerId?: RemoteId;
  readonly links?: readonly RecordRef[];
  readonly customFields?: CustomFieldWrite;
}

/** The body of a write of an activity: the shared fields, then the parts of its kind. */
export function activitySent(base: JsonObject, changes: BaseChanges, parts: readonly Part[]): Outcome<JsonObject> {
  return joinParts(base, [
    { ok: true, value: { ...entry('subject', changes.subject), ...entry('note', changes.body) } },
    idPart('ownerId', 'owner_id', changes.ownerId),
    ...linksSent(changes.links),
    ...parts,
    customSent(changes.customFields),
  ]);
}
