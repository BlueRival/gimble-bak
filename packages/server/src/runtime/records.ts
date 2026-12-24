import type { z } from 'zod';
import type { Failure, Outcome } from '../contract/outcome.js';
import { checkFieldsOnRead } from '../fields/check.js';
import type { Issue } from '../model/errors.js';
import type { CustomFields, FieldDefinition } from '../model/fields.js';
import { type ObjectType, type Page, page } from '../model/operations.js';
import type { RemoteId } from '../model/primitives.js';
import { recheck } from './facts.js';
import { badOutput, received } from './output.js';
import type { Site } from './report.js';
import type { Session } from './session.js';

/** The parts of a record that are looked at here, whatever the object is. */
export interface Row {
  readonly id: RemoteId;
  readonly customFields?: CustomFields;
}

/** A call that the connector has answered. */
export interface Answered {
  readonly session: Session;
  readonly site: Site;
  readonly objectType: ObjectType;
  /** The CRM has already changed a record, so a failure must not look as if trying again were safe. */
  readonly wrote: boolean;
  /** The custom fields the application asked for. Absent means all. */
  readonly keys?: readonly string[] | undefined;
}

const unchecked: readonly Issue[] = [
  { path: 'customFields', message: 'The record was written, but its fields could not be checked.' },
];

/** Checks custom fields against their definitions. `prefix` gives the start of the path of each record. */
async function checkCustomFields(
  { session, site, objectType, wrote }: Answered,
  records: readonly Row[],
  prefix: (index: number) => string,
): Promise<Failure | undefined> {
  if (records.every(({ customFields = {} }) => Object.keys(customFields).length === 0)) return undefined;
  const problems = (definitions: readonly FieldDefinition[]): readonly Issue[] | undefined => {
    const issues = records.flatMap(({ customFields = {} }, index) =>
      checkFieldsOnRead(customFields, definitions).map((issue) => ({ ...issue, path: prefix(index) + issue.path })),
    );
    return issues.length === 0 ? undefined : issues;
  };
  const checked = await recheck(session.facts.definitions, objectType, problems);
  if (!checked.ok) return wrote ? badOutput(site, unchecked) : checked;
  return checked.value && badOutput(site, checked.value);
}

/** Leaves out the custom fields that were not asked for. */
function pick<R extends Row>(record: R, keys: readonly string[] | undefined): R {
  if (keys === undefined || record.customFields === undefined) return record;
  const wanted = Object.entries(record.customFields).filter(([key]) => keys.includes(key));
  return { ...record, customFields: Object.fromEntries(wanted) };
}

export async function receiveRecord<R extends Row>(
  answered: Answered,
  schema: z.ZodType<R, object>,
  outcome: Outcome<R>,
): Promise<Outcome<R>> {
  const record = await received(answered.site, schema, outcome);
  if (!record.ok) return record;
  const wrong = await checkCustomFields(answered, [record.value], () => '');
  return wrong ?? { ok: true, value: pick(record.value, answered.keys) };
}

/** Checks a page of records. */
export async function receiveRecords<R extends Row>(
  answered: Answered,
  schema: z.ZodType<R, object>,
  outcome: Outcome<Page<R>>,
): Promise<Outcome<Page<R>>> {
  const listed = await received<Page<R>, Page<object>>(answered.site, page(schema), outcome);
  if (!listed.ok) return listed;
  const { items } = listed.value;
  const wrong = await checkCustomFields(answered, items, (index) => `items.${index}.`);
  if (wrong !== undefined) return wrong;
  return { ok: true, value: { ...listed.value, items: items.map((one) => pick(one, answered.keys)) } };
}

/** Turns the position of the connector in a page into the cursor the application gets. */
export function rewrap<T>(outcome: Outcome<Page<T>>, wrap: (next: string) => string): Outcome<Page<T>> {
  if (!outcome.ok) return outcome;
  const { items, nextCursor } = outcome.value;
  return { ok: true, value: nextCursor === undefined ? { items } : { items, nextCursor: wrap(nextCursor) } };
}
