import { z } from 'zod';
import { CustomFieldWrite } from './fields.js';
import { DueKind, Instant, LocalDate, RemoteId } from './primitives.js';
import { recordMeta, RecordRef } from './shared.js';

const activityDetails = {
  subject: z.string().exactOptional(),
  /** Plain text. */
  body: z.string().exactOptional(),
  /** Rich text as the CRM stores it. Gimble does not make it safe to show on a page. */
  bodyHtml: z.string().exactOptional(),
  ownerId: RemoteId.exactOptional(),
};

const activityRead = {
  ...recordMeta,
  ...activityDetails,
  /** The company, contacts, lead and deal this belongs to. */
  links: z.array(RecordRef).readonly(),
};

const activityWrite = {
  ...activityDetails,
  links: z.array(RecordRef).min(1, 'Link this to at least one record.').readonly(),
  customFields: CustomFieldWrite.exactOptional(),
};

/** When a task is due: a calendar date, or a moment, whichever the CRM keeps. */
export const Due = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal(DueKind.enum.date), date: LocalDate }).readonly(),
  z.strictObject({ kind: z.literal(DueKind.enum.instant), at: Instant }).readonly(),
]);
export type Due = z.infer<typeof Due>;

const taskDetails = {
  due: Due.exactOptional(),
  done: z.boolean(),
  priority: z.enum(['low', 'normal', 'high']).exactOptional(),
  /** An option key of the field definition whose `unifiedField` is "taskStatus". */
  taskStatus: z.string().exactOptional(),
};
export const Task = z
  .strictObject({ ...activityRead, ...taskDetails, completedAt: Instant.exactOptional() })
  .readonly();
export type Task = z.infer<typeof Task>;
const taskWrite = z.strictObject({ ...activityWrite, ...taskDetails });
export const TaskCreate = taskWrite.readonly();
export type TaskCreate = z.infer<typeof TaskCreate>;
export const TaskUpdate = taskWrite.exactPartial().readonly();
export type TaskUpdate = z.infer<typeof TaskUpdate>;

const direction = z.enum(['inbound', 'outbound']).exactOptional();

const callDetails = {
  at: Instant,
  direction,
  durationSeconds: z.number().int().nonnegative().exactOptional(),
  /** An option key of the field definition whose `unifiedField` is "outcome". */
  outcome: z.string().exactOptional(),
  phone: z.string().exactOptional(),
};
export const Call = z.strictObject({ ...activityRead, ...callDetails }).readonly();
export type Call = z.infer<typeof Call>;
const callWrite = z.strictObject({ ...activityWrite, ...callDetails });
export const CallCreate = callWrite.readonly();
export type CallCreate = z.infer<typeof CallCreate>;
export const CallUpdate = callWrite.exactPartial().readonly();
export type CallUpdate = z.infer<typeof CallUpdate>;

export const MeetingAttendee = z
  .strictObject({
    email: z.string().exactOptional(),
    name: z.string().exactOptional(),
    /** The contact, lead or user, when the CRM links one. */
    ref: RecordRef.exactOptional(),
    response: z.enum(['accepted', 'declined', 'tentative', 'none']).exactOptional(),
  })
  .readonly();
export type MeetingAttendee = z.infer<typeof MeetingAttendee>;

const meetingDetails = {
  /** For an all-day meeting, midnight UTC of its first day. */
  startAt: Instant,
  /** For an all-day meeting, midnight UTC of the day after its last day. */
  endAt: Instant,
  allDay: z.boolean(),
  location: z.string().exactOptional(),
  attendees: z.array(MeetingAttendee).readonly(),
};
export const Meeting = z.strictObject({ ...activityRead, ...meetingDetails }).readonly();
export type Meeting = z.infer<typeof Meeting>;
const meetingWrite = z.strictObject({ ...activityWrite, ...meetingDetails });
export const MeetingCreate = meetingWrite.readonly();
export type MeetingCreate = z.infer<typeof MeetingCreate>;
export const MeetingUpdate = meetingWrite.exactPartial().readonly();
export type MeetingUpdate = z.infer<typeof MeetingUpdate>;

export const Note = z.strictObject(activityRead).readonly();
export type Note = z.infer<typeof Note>;
const noteWrite = z.strictObject(activityWrite);
export const NoteCreate = noteWrite.readonly();
export type NoteCreate = z.infer<typeof NoteCreate>;
export const NoteUpdate = noteWrite.exactPartial().readonly();
export type NoteUpdate = z.infer<typeof NoteUpdate>;

const loggedEmailDetails = {
  at: Instant,
  direction,
  from: z.string().exactOptional(),
  to: z.array(z.string()).readonly(),
  cc: z.array(z.string()).readonly(),
};
/** An email logged in the CRM. Writing one does not send it. */
export const LoggedEmail = z.strictObject({ ...activityRead, ...loggedEmailDetails }).readonly();
export type LoggedEmail = z.infer<typeof LoggedEmail>;
const loggedEmailWrite = z.strictObject({ ...activityWrite, ...loggedEmailDetails });
export const LoggedEmailCreate = loggedEmailWrite.readonly();
export type LoggedEmailCreate = z.infer<typeof LoggedEmailCreate>;
export const LoggedEmailUpdate = loggedEmailWrite.exactPartial().readonly();
export type LoggedEmailUpdate = z.infer<typeof LoggedEmailUpdate>;
