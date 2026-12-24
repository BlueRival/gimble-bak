import { z } from 'zod';
import { fail, type Failure } from '../contract/outcome.js';
import { normalizeDomain, normalizeEmail, normalizeName, phoneDigits } from '../fields/normalize.js';
import type { Due } from '../model/activities.js';
import type { Issue } from '../model/errors.js';
import type { ObjectCapabilities, ObjectType, Operation, SearchField, SearchQuery } from '../model/operations.js';
import type { LeadConvert } from '../model/people.js';
import type { DeleteOptions, RecordRef, UpdateOptions } from '../model/shared.js';
import { type Features, isWritable } from './support.js';

// Compares a call with what the connection supports. Each check returns why the call is refused, or undefined.

type Refused = Failure | undefined;

/** The parts of a write that are looked at here, whatever the object is. */
interface Write {
  readonly customFields?: object;
  readonly links?: readonly Pick<RecordRef, 'objectType'>[];
  readonly due?: Pick<Due, 'kind'> & { readonly at?: string };
  readonly at?: string;
  readonly startAt?: string;
  readonly endAt?: string;
}

interface Change {
  readonly changes: Write;
  readonly options: UpdateOptions;
  /** The fields of the record that can be empty. */
  readonly optional: ReadonlySet<string>;
}

const dayMs = 86_400_000;

export const unsupportedOperation = fail(
  'unsupported',
  'This connection does not support this operation. See capabilities().',
);
const nothingToChange = fail('validation_failed', 'Nothing was given to change.');

function unsupported(issues: readonly Issue[]): Refused {
  if (issues.length === 0) return undefined;
  return fail('unsupported', 'This connection does not support a part of this call. The issues name it.', { issues });
}

/** The answer to a call with input that is not valid. */
export function invalid(issues: readonly Issue[]): Failure {
  return fail('validation_failed', 'Some of the input is not valid. The issues name it.', { issues });
}

function invalidIfAny(issues: readonly Issue[]): Refused {
  return issues.length === 0 ? undefined : invalid(issues);
}

function expectedVersionIssues({ optimisticConcurrency }: Features, options: DeleteOptions): readonly Issue[] {
  if (optimisticConcurrency || options.expectedVersion === undefined) return [];
  return [{ path: 'expectedVersion', message: 'This connection cannot compare versions of this record type.' }];
}

/** False, or an empty list: what a field the connection cannot hold may still be given as, since a schema needs it. */
const EmptyValue = z.union([z.literal(false), z.array(z.never()).max(0)]);

/**
 * The fields given that cannot be written this way, leaving out those given at their empty value. Custom fields are
 * checked against their own definitions.
 */
function unwritable({ fields }: Features, input: Write, by: 'create' | 'update'): readonly Issue[] {
  return Object.entries(input)
    .filter(
      ([name, value]) =>
        name !== 'customFields' && !isWritable(fields[name], by) && !EmptyValue.safeParse(value).success,
    )
    .map(([path]) => ({ path, message: `This connection cannot ${by} a record with this field.` }));
}

function extraLinks({ maxLinks = {} }: Features, { links = [] }: Write): readonly Issue[] {
  const position = (index: number, objectType: ObjectType) =>
    links.slice(0, index).filter((link) => link.objectType === objectType).length;
  return links.flatMap(({ objectType }, index) => {
    const most = maxLinks[objectType];
    if (most === undefined || position(index, objectType) < most) return [];
    return [{ path: `links.${index}`, message: `A record can have at most ${most} links of type ${objectType}.` }];
  });
}

function dueOfOtherKind({ dueKinds }: Features, { due }: Write): readonly Issue[] {
  if (dueKinds === undefined || due === undefined || dueKinds.includes(due.kind)) return [];
  return [{ path: 'due', message: `This connection keeps a task's due as one of: ${dueKinds.join(', ')}.` }];
}

const unitMs = { day: dayMs, minute: 60_000 } as const;
const unitName = { day: 'whole days', minute: 'whole minutes' } as const;

function momentsOffUnit({ timePrecision }: Features, { due, at, startAt, endAt }: Write): readonly Issue[] {
  if (timePrecision === undefined) return [];
  const moments = { at, startAt, endAt, 'due.at': due?.kind === 'instant' ? due.at : undefined };
  return Object.entries(moments)
    .filter(([, moment]) => moment !== undefined && Date.parse(moment) % unitMs[timePrecision] !== 0)
    .map(([path]) => ({ path, message: `This connection keeps these times in ${unitName[timePrecision]} of UTC.` }));
}

/** What makes a write invalid for this connection, on create and on update alike. */
function writeIssues(features: Features, input: Write): readonly Issue[] {
  return [...extraLinks(features, input), ...dueOfOtherKind(features, input), ...momentsOffUnit(features, input)];
}

export function checkOperation(capabilities: ObjectCapabilities | undefined, operation: Operation): Refused {
  return capabilities?.operations.includes(operation) === true ? undefined : unsupportedOperation;
}

export function checkList({ modifiedSince }: Features, query: { readonly modifiedSince?: string }): Refused {
  if (modifiedSince !== 'none' || query.modifiedSince === undefined) return undefined;
  return unsupported([{ path: 'modifiedSince', message: 'This connection cannot list by time of change.' }]);
}

const normalizers = {
  email: normalizeEmail,
  phone: phoneDigits,
  domain: normalizeDomain,
  name: normalizeName,
} as const satisfies Record<SearchField, (value: string) => string>;

export function checkSearch({ searchFields }: Features, { field, value }: SearchQuery): Refused {
  if (!searchFields.includes(field)) {
    return unsupported([{ path: 'field', message: `This connection cannot search this record type by ${field}.` }]);
  }
  if (normalizers[field](value) !== '') return undefined;
  return invalid([{ path: 'value', message: `This has no ${field} to search for.` }]);
}

export function checkDeleted({ deletedWindowDays }: Features, since: string, now: number): Refused {
  if (deletedWindowDays === undefined || now - Date.parse(since) <= deletedWindowDays * dayMs) return undefined;
  const message = `This connection lists deleted records of the last ${deletedWindowDays} days only.`;
  return unsupported([{ path: 'since', message }]);
}

export function checkDelete(features: Features, options: DeleteOptions): Refused {
  return unsupported(expectedVersionIssues(features, options));
}

export function checkCreate(features: Features, input: Write): Refused {
  const missing = Object.entries(features.fields)
    .filter(([name, { requiredOnCreate }]) => requiredOnCreate && !Object.hasOwn(input, name))
    .map(([path]) => ({ path, message: 'This connection needs this field to create a record.' }));
  return (
    unsupported(unwritable(features, input, 'create')) ?? invalidIfAny([...missing, ...writeIssues(features, input)])
  );
}

function changesNothing({ customFields = {}, ...unified }: Write, clear: readonly string[]): boolean {
  return [...Object.keys(unified), ...Object.keys(customFields), ...clear].length === 0;
}

function unclearable({ fields }: Features, names: readonly string[]): readonly Issue[] {
  return names
    .filter((name) => fields[name]?.clearable !== true || !isWritable(fields[name], 'update'))
    .map((path) => ({ path, message: 'This connection cannot empty this field.' }));
}

export function checkUpdate(features: Features, { changes, options, optional }: Change): Refused {
  const clear = options.clear ?? [];
  if (changesNothing(changes, clear)) return nothingToChange;
  const notOptional = clear
    .filter((name) => !optional.has(name))
    .map((path) => ({ path, message: 'Only an optional field of the record can be emptied.' }));
  const alsoWritten = clear
    .filter((name) => optional.has(name) && Object.hasOwn(changes, name))
    .map((path) => ({ path, message: 'Write this field or empty it, not both.' }));
  const impossible = [
    ...unwritable(features, changes, 'update'),
    ...unclearable(
      features,
      clear.filter((name) => optional.has(name)),
    ),
    ...expectedVersionIssues(features, options),
  ];
  return unsupported(impossible) ?? invalidIfAny([...notOptional, ...alsoWritten, ...writeIssues(features, changes)]);
}

export function checkConvert({ convertRequires = [] }: Features, { deal }: LeadConvert): Refused {
  if (deal === undefined && convertRequires.includes('deal')) {
    return invalid([{ path: 'deal', message: 'This connection makes a deal for every conversion. Give the deal.' }]);
  }
  const needsDate = convertRequires.includes('deal.closeDate');
  if (!needsDate || deal === undefined || deal.closeDate !== undefined) return undefined;
  return invalid([{ path: 'deal.closeDate', message: 'This connection needs a close date to make a deal.' }]);
}
