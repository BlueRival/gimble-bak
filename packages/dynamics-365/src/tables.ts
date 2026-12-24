// The tables behind the unified objects: the logical name, the name of the set in addresses, and the primary key, from:
// reference/entities/account, and the same page for each table
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { ObjectType } from '@gimble/server';

export interface Table {
  readonly name: string;
  readonly set: string;
  readonly key: string;
}

export const tables = {
  user: { name: 'systemuser', set: 'systemusers', key: 'systemuserid' },
  company: { name: 'account', set: 'accounts', key: 'accountid' },
  contact: { name: 'contact', set: 'contacts', key: 'contactid' },
  lead: { name: 'lead', set: 'leads', key: 'leadid' },
  deal: { name: 'opportunity', set: 'opportunities', key: 'opportunityid' },
  task: { name: 'task', set: 'tasks', key: 'activityid' },
  call: { name: 'phonecall', set: 'phonecalls', key: 'activityid' },
  meeting: { name: 'appointment', set: 'appointments', key: 'activityid' },
  email: { name: 'email', set: 'emails', key: 'activityid' },
  note: { name: 'annotation', set: 'annotations', key: 'annotationid' },
} as const satisfies Partial<Record<ObjectType, Table>>;

const objectTypes = new Map<string, ObjectType>([
  ['systemuser', 'user'],
  ['account', 'company'],
  ['contact', 'contact'],
  ['lead', 'lead'],
  ['opportunity', 'deal'],
]);

/** The unified object that a table other records point to is, or nothing for any other table. */
export const objectTypeOf = (table: string | undefined) => objectTypes.get(table ?? '');

/** The table of a unified object that other records can point to. */
export function tableOf(objectType: ObjectType): Table | undefined {
  return Object.values(tables).find(({ name }) => objectTypes.get(name) === objectType);
}
