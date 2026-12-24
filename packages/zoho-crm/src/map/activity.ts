// What Zoho CRM tasks, calls and events share, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (Who_Id, a contact; What_Id, any other record,
// with its module in $se_module, which is mandatory with it)
// https://www.zoho.com/crm/developer/docs/api/v8/Get-Records-through-COQL-Query.html ('What_Id->Leads.Last_Name': a
// field of the record in What_Id when it is of that module)
import type { JsonObject, ObjectType, RecordRef } from '@gimble/server';
import type { Row } from '../vendor/record.js';
import type { UnifiedFields } from './fields.js';
import { entry, invalid, type Part, text } from './record.js';
import { instantOf } from './time.js';
import { linkedId } from './values.js';

/** The modules of the records an activity can belong to, by unified object. */
export const modules = new Map<ObjectType, string>([
  ['company', 'Accounts'],
  ['contact', 'Contacts'],
  ['deal', 'Deals'],
  ['lead', 'Leads'],
]);

export interface Link {
  readonly objectType: ObjectType;
  readonly id: string;
}

/** The link to a record of a module, or none for a module that is no unified object. */
export function linkTo(module: string | undefined, id: string | undefined): readonly Link[] {
  const objectType = [...modules].find(([, name]) => name === module)?.[0];
  return objectType === undefined || id === undefined ? [] : [{ objectType, id }];
}

const whatModules = ['Accounts', 'Deals', 'Leads'] as const;
const whatColumn = (module: string) => `What_Id->${module}.id`;

/** The columns a query needs for the links: the contact, and the record of each module in What_Id. */
export const linkColumns = ['Who_Id', ...whatModules.map((module) => `'${whatColumn(module)}'`)];

/** The links of an activity: from the module it names, or from the columns of a query. */
export function linksOf(record: Row): readonly Link[] {
  const queried = whatModules.flatMap((module) => linkTo(module, text(record, whatColumn(module))));
  const named = linkTo(text(record, '$se_module'), linkedId(record['What_Id']));
  return [...linkTo('Contacts', linkedId(record['Who_Id'])), ...(queried.length > 0 ? queried : named)];
}

function aboutSent(what: RecordRef | undefined): JsonObject {
  const module = what === undefined ? undefined : modules.get(what.objectType);
  if (what === undefined || module === undefined) return { What_Id: null };
  return { What_Id: { id: what.id }, $se_module: module };
}

/** The links of a write. A link the write leaves out is emptied. */
export function linksSent(links: readonly RecordRef[] | undefined): Part {
  if (links === undefined) return { ok: true, value: {} };
  const contacts = links.filter(({ objectType }) => objectType === 'contact');
  const others = links.filter(({ objectType }) => objectType !== 'contact');
  if (contacts.length > 1 || others.length > 1) {
    return invalid('links', 'This links to at most one contact, and at most one company, deal or lead.');
  }
  const [who] = contacts;
  return { ok: true, value: { Who_Id: who === undefined ? null : { id: who.id }, ...aboutSent(others[0]) } };
}

/** The fields every activity has, by API name. */
export const activityUnified: UnifiedFields = {
  id: 'id',
  Created_Time: 'createdAt',
  Modified_Time: 'updatedAt',
  Description: 'body',
  Owner: 'ownerId',
  Who_Id: 'links',
  What_Id: 'links',
  $se_module: 'links',
};

export const baseOf = (record: Row) => ({
  id: record.id,
  ...entry('createdAt', instantOf(text(record, 'Created_Time'))),
  ...entry('updatedAt', instantOf(text(record, 'Modified_Time'))),
  ...entry('body', text(record, 'Description')),
  ...entry('ownerId', linkedId(record['Owner'])),
  links: linksOf(record),
});

export const baseSent = ({ body, ownerId }: { readonly body?: string; readonly ownerId?: string }) => ({
  ...entry('Description', body),
  ...entry('Owner', ownerId === undefined ? undefined : { id: ownerId }),
});
