// How tasks become unified tasks and back, written from these sections of https://developers.freshworks.com/crm/api/:
// #tasks (the fields; status 0 is open and 1 is completed)
import { type JsonObject, type JsonValue, Task, type TaskUpdate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { Row } from '../vendor/record.js';
import { linksOf, linksSent } from './activity.js';
import type { UnifiedFields } from './fields.js';
import {
  baseOf,
  clearedSent,
  type Edit,
  entry,
  idPart,
  joinParts,
  linkedId,
  text,
  valueAt,
  type View,
} from './record.js';
import { instantOf, timeSent } from './time.js';

const taskCleared: UnifiedFields = { description: 'body' };

/** Older answers may give the status as true or false: the docs call it a boolean, and show 0 and 1. */
const completed: ReadonlySet<JsonValue | undefined> = new Set([1, true]);

export function taskOf(record: Row, view: View): Task {
  const at = instantOf(text(record, 'due_date'));
  return Task.parse({
    ...baseOf(record, view),
    ...entry('subject', text(record, 'title')),
    ...entry('body', text(record, 'description')),
    ...entry('ownerId', linkedId(record, 'owner_id')),
    ...entry('due', at === undefined ? undefined : { kind: 'instant', at }),
    done: completed.has(valueAt(record, 'status')),
    links: linksOf(record),
  });
}

export function taskSent(changes: TaskUpdate, _view: View, { clear }: Edit): Outcome<JsonObject> {
  const { due, done } = changes;
  const plain = {
    ...entry('title', changes.subject),
    ...entry('description', changes.body),
    // Core lets only a moment through, which is the one kind of due the features declare.
    ...entry('due_date', due?.kind === 'instant' ? timeSent(due.at) : undefined),
    ...entry('status', done === undefined ? undefined : Number(done)),
  };
  return joinParts([
    clearedSent(taskCleared, clear),
    { ok: true, value: plain },
    idPart('ownerId', 'owner_id', changes.ownerId),
    linksSent(changes.links),
  ]);
}
