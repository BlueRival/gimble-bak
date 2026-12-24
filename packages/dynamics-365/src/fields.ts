// Field definitions and tenant settings, written from:
// webapi/query-metadata-web-api (EntityDefinitions(LogicalName='account')/Attributes; what only one type of column
// has, such as its options, is read by naming the type)
// reference/entities/organization (basecurrencyid)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { CurrencyCode, type FieldDefinition, type Page } from '@gimble/server';
import { type FieldsContext, fail, type FieldsHandler, type Outcome } from '@gimble/server/connector';
import { z } from 'zod';
import { namespace } from './api.js';
import { classify } from './classify.js';
import { appointmentUnified, phonecallUnified, taskUnified } from './map/activity.js';
import { accountUnified } from './map/company.js';
import { contactUnified } from './map/contact.js';
import { opportunityUnified } from './map/deal.js';
import { definitionOf, isField } from './map/fields.js';
import { leadUnified } from './map/lead.js';
import { type Query, request, selectAll } from './query.js';
import { tables } from './tables.js';
import { type Column, Columns } from './vendor/field.js';

const sources = {
  company: accountUnified,
  contact: contactUnified,
  lead: leadUnified,
  deal: opportunityUnified,
  task: taskUnified,
  call: phonecallUnified,
  meeting: appointmentUnified,
} as const;
const hasSource = (objectType: string): objectType is keyof typeof sources => Object.hasOwn(sources, objectType);
/** The objects whose columns are not offered as fields. */
const fieldless: ReadonlySet<string> = new Set(['user', 'pipeline', 'note', 'email']);

const common = [
  'LogicalName',
  'AttributeType',
  'AttributeTypeName',
  'AttributeOf',
  'IsCustomAttribute',
  'IsValidForRead',
  'IsValidForCreate',
  'IsValidForUpdate',
  'RequiredLevel',
  'DisplayName',
].join(',');

const options = { $select: 'LogicalName', $expand: 'OptionSet' } as const;
/** What to read of every column, then of the columns of one type. */
const reads: readonly (readonly [type: string | undefined, query: Query])[] = [
  [undefined, { $select: common }],
  ['String', { $select: 'LogicalName,MaxLength,FormatName' }],
  ['Memo', { $select: 'LogicalName,MaxLength' }],
  ['DateTime', { $select: 'LogicalName,DateTimeBehavior' }],
  ['Money', { $select: 'LogicalName,Precision' }],
  ['Decimal', { $select: 'LogicalName,Precision' }],
  ['Lookup', { $select: 'LogicalName,Targets' }],
  ['Picklist', options],
  ['MultiSelectPicklist', options],
  ['Status', options],
];

async function fieldsOf(ctx: FieldsContext, objectType: keyof typeof sources): Promise<Outcome<Page<FieldDefinition>>> {
  const path = `EntityDefinitions(LogicalName='${tables[objectType].name}')/Attributes`;
  const columns = new Map<string, Column>();
  for (const [type, query] of reads) {
    const address = type === undefined ? path : `${path}/${namespace}.${type}AttributeMetadata`;
    const got = await ctx.http.json({ ...request(ctx, `fields.${objectType}`, address), query }, Columns, classify);
    if (!got.ok) return got;
    for (const column of got.value.value.value) {
      const before = columns.get(column.LogicalName);
      if (type === undefined || before !== undefined) columns.set(column.LogicalName, { ...before, ...column });
    }
  }
  const items = [...columns.values()].filter(isField);
  return { ok: true, value: { items: items.map((column) => definitionOf(objectType, column, sources[objectType])) } };
}

const Organization = z.looseObject({
  basecurrencyid: z.looseObject({ isocurrencycode: CurrencyCode }).nullish(),
});

export const fields: FieldsHandler = {
  list: (ctx, objectType) => {
    if (hasSource(objectType)) return fieldsOf(ctx, objectType);
    if (fieldless.has(objectType)) return Promise.resolve({ ok: true, value: { items: [] } });
    return Promise.resolve(fail('unsupported', `This connection has no fields for ${objectType}.`));
  },
  settings: async (ctx) => {
    const query = { $select: 'organizationid', $expand: 'basecurrencyid($select=isocurrencycode)' };
    const got = await selectAll(ctx, { operation: 'settings', set: 'organizations', query }, Organization);
    if (!got.ok) return got;
    const currency = got.value[0]?.basecurrencyid?.isocurrencycode;
    return { ok: true, value: currency === undefined ? {} : { defaultCurrency: currency } };
  },
};
