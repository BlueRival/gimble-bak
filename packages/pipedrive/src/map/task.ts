// How a task maps to and from a Pipedrive activity of any type but call and meeting. Written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST, PATCH /activities: due_date, due_time, done,
// marked_as_done_time)
import { type Due, type JsonObject, LocalDate, type Task, type TaskUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { VendorActivity } from '../vendor/activity.js';
import { activityCleared, activitySent, activityUnified, baseOf, type Edit } from './activity.js';
import { instantAt, momentOf, momentSent } from './activity.js';
import type { UnifiedFields } from './fields.js';
import { clearedSent, entry, type Part, type View } from './record.js';
import { v2Instant } from './time.js';

export const taskUnified: UnifiedFields = {
  ...activityUnified,
  due_date: 'due',
  due_time: 'due',
  done: 'done',
  marked_as_done_time: 'completedAt',
};

/** A due date with no time is a date; with a time it is a moment in UTC. */
function dueOf(activity: VendorActivity): Due | undefined {
  const date = LocalDate.safeParse(activity.due_date?.slice(0, 10)).data;
  if (date === undefined) return undefined;
  const moment = momentOf(activity.due_date, activity.due_time);
  return activity.due_time && moment !== undefined
    ? { kind: 'instant', at: instantAt(moment) }
    : { kind: 'date', date };
}

export function taskOf(activity: VendorActivity, view: View): Task {
  const done = activity.done === true;
  return {
    ...baseOf(activity, view),
    ...entry('due', dueOf(activity)),
    done,
    ...entry('completedAt', done ? v2Instant(activity.marked_as_done_time) : undefined),
  };
}

function dueSent(due: Due | undefined): Part {
  if (due === undefined) return { ok: true, value: {} };
  if (due.kind === 'date') return { ok: true, value: { due_date: due.date, due_time: null } };
  return momentSent(Date.parse(due.at));
}

/** The body of a create or an update of a task. */
export function taskSent(changes: TaskUpdate, _view: View, { clear }: Edit<Task>): Outcome<JsonObject> {
  return activitySent(clearedSent(activityCleared, clear), changes, [
    { ok: true, value: entry('done', changes.done) },
    dueSent(changes.due),
  ]);
}
