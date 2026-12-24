// How a write points a record to another one, written from:
// webapi/associate-disassociate-table-rows (the relationship with @odata.bind and the address of the other record;
// the relationship alone with null to take the link away)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { JsonObject } from '@gimble/server';
import type { Table } from '../tables.js';
import { guid } from '../vendor/record.js';
import { invalid, type Part } from './record.js';

/** A relationship through which a column points to records of a table. */
export interface Relationship {
  readonly column: string;
  readonly table: string;
  /** The name of the relationship in a write, such as `parentcustomerid_account`. */
  readonly name: string;
}

/** Points a relationship to a record. Only a record id goes into the address. */
export function linkSent(path: string, name: string, to: { readonly table: Table; readonly id: string }): Part {
  if (!guid.test(to.id)) return invalid(path, 'This is not the id of a record of this CRM.');
  return { ok: true, value: { [`${name}@odata.bind`]: `/${to.table.set}(${to.id})` } };
}

/** The same, for a unified field that a write may leave out. */
export const fieldLinkSent = (path: string, name: string, to: { table: Table; id: string | undefined }): Part =>
  to.id === undefined ? { ok: true, value: {} } : linkSent(path, name, { table: to.table, id: to.id });

/** Takes the links of a column away. */
export const unlinked = (relationships: readonly Relationship[], column: string): JsonObject =>
  Object.fromEntries(relationships.filter((each) => each.column === column).map(({ name }) => [name, null]));
