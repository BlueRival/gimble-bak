/** Check 11: the same case under two versions gives a record with the same id and field keys. */
import type { ObjectType } from '../index.js';
import type { Returned } from './run-call.js';

/** The record one call fixture of a version returned. */
export interface CaseRecord {
  readonly objectType: ObjectType;
  readonly name: string;
  readonly record: Returned;
}

/** The records the call fixtures of one version returned. */
export interface VersionRecords {
  readonly version: string;
  readonly records: readonly CaseRecord[];
}

/** One case whose record differs from the record of the same case in an earlier version. */
export interface Disagreement {
  readonly version: string;
  readonly objectType: ObjectType;
  readonly message: string;
}

function differences(first: Returned, other: Returned, version: string): readonly string[] {
  const asIn = `as in version "${version}"`;
  const id = first.id === other.id ? [] : [`its record's id should be "${first.id}", ${asIn}, and was "${other.id}".`];
  const lacks = first.keys.filter((key) => !other.keys.includes(key));
  const extra = other.keys.filter((key) => !first.keys.includes(key));
  const parts = [
    ...(lacks.length > 0 ? [`lacks ${lacks.join(', ')}`] : []),
    ...(extra.length > 0 ? [`has ${extra.join(', ')} too`] : []),
  ];
  if (parts.length === 0) return id;
  return [...id, `its record should have the field keys of version "${version}", and it ${parts.join(' and ')}.`];
}

/** Compares each case's record with the record of the same object and case name in the first version that has it. */
export function agreementFaults(versions: readonly VersionRecords[]): readonly Disagreement[] {
  const first = new Map<string, { readonly version: string; readonly record: Returned }>();
  const found: Disagreement[] = [];
  for (const { version, records } of versions) {
    for (const { objectType, name, record } of records) {
      const key = `${objectType}/${name}`;
      const seen = first.get(key);
      if (seen === undefined) first.set(key, { version, record });
      else {
        const where = `Version "${version}", ${objectType} case "${name}": `;
        const problems = differences(seen.record, record, seen.version);
        found.push(...problems.map((problem) => ({ version, objectType, message: `${where}${problem}` })));
      }
    }
  }
  return found;
}
