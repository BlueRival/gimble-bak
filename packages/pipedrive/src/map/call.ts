// How a call maps to and from a Pipedrive activity of type call. Written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST, PATCH /activities: due_date, due_time,
// duration "in H:MM format")
import type { Call, CallUpdate, JsonObject } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { VendorActivity } from '../vendor/activity.js';
import {
  activityCleared,
  type Edit,
  activitySent,
  activityUnified,
  baseOf,
  clockMs,
  durationSent,
  instantAt,
  momentSent,
  startOf,
} from './activity.js';
import type { UnifiedFields } from './fields.js';
import { clearedSent, entry, type Part, type View } from './record.js';

const callCleared: UnifiedFields = { ...activityCleared, duration: 'durationSeconds' };

export const callUnified: UnifiedFields = { ...activityUnified, ...callCleared, due_date: 'at', due_time: 'at' };

export function callOf(activity: VendorActivity, view: View): Call {
  const duration = clockMs(activity.duration);
  return {
    ...baseOf(activity, view),
    at: instantAt(startOf(activity)),
    ...entry('durationSeconds', duration === undefined ? undefined : duration / 1000),
  };
}

const lengthSent = (seconds: number | undefined): Part =>
  seconds === undefined ? { ok: true, value: {} } : durationSent('durationSeconds', seconds * 1000);

/** The body of a create or an update of a call. */
export function callSent(changes: CallUpdate, _view: View, { clear }: Edit<Call>): Outcome<JsonObject> {
  return activitySent(clearedSent(callCleared, clear), changes, [
    changes.at === undefined ? { ok: true, value: {} } : momentSent(Date.parse(changes.at)),
    lengthSent(changes.durationSeconds),
  ]);
}
