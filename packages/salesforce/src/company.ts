// Salesforce accounts as unified companies. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_account.htm (Name is required; OwnerId always names a user; an account has no status;
// a deleted account goes to the Recycle Bin and can be undeleted)
// https://developer.salesforce.com/docs/atlas.en-us.soql_sosl.meta/soql_sosl/
// sforce_api_calls_soql_select_comparisonoperators.htm (= and LIKE on text ignore case, so the rows a search finds are
// checked again for the exact value; LIKE matches a domain anywhere in the website)
import type { Company, CompanyCreate, CompanyUpdate, ObjectCapabilities, Page, SearchField, SearchQuery } from 'gimble';
import {
  type CallContext,
  fail,
  normalizeDomain,
  normalizeName,
  type ObjectHandler,
  type Outcome,
} from 'gimble/connector';
import { deletedWindowDays, readOnly, readWrite, unreadable } from './features.js';
import { accountSent, companyOf } from './map/company.js';
import { recordHandlers } from './records.js';
import { soqlContaining, soqlText } from './soql.js';

const handlers = recordHandlers<Company, CompanyUpdate>({
  objectType: 'company',
  sobject: 'Account',
  mergeColumn: 'MasterRecordId',
  read: companyOf,
  sent: accountSent,
});

/** How a search on one field finds its rows, and which of them have the value exactly. */
interface Match {
  readonly condition: string;
  readonly same: (company: Company) => boolean;
}

function nameMatch(value: string): Match {
  const name = normalizeName(value);
  return { condition: `Name = ${soqlText(name)}`, same: (company) => normalizeName(company.name) === name };
}

function domainMatch(value: string): Match {
  const domain = normalizeDomain(value);
  return { condition: `Website LIKE ${soqlContaining(domain)}`, same: (company) => company.domain === domain };
}

/** The match of each field a search can name; a field with none is not searched. */
const matches: Readonly<Record<SearchField, ((value: string) => Match) | undefined>> = {
  name: nameMatch,
  domain: domainMatch,
  email: undefined,
  phone: undefined,
};

async function search(ctx: CallContext, query: SearchQuery): Promise<Outcome<Page<Company>>> {
  const match = matches[query.field];
  if (match === undefined) return fail('unsupported', 'This CRM searches companies by name or domain only.');
  const { condition, same } = match(query.value);
  const page = await handlers.search(ctx, {
    condition,
    ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
  });
  if (!page.ok) return page;
  return { ok: true, value: { ...page.value, items: page.value.items.filter(same) } };
}

export const companies: ObjectHandler<Company, CompanyCreate, CompanyUpdate> = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update: (ctx, id, { changes, options }) => handlers.update(ctx, id, { changes, clear: options.clear ?? [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
  listDeleted: handlers.listDeleted,
  search,
};

export const companyFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'best_effort',
  searchFields: ['domain', 'name'],
  searchConsistency: 'immediate',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  deletedWindowDays,
  fields: {
    name: { ...readWrite, requiredOnCreate: true, clearable: false },
    domain: readOnly,
    website: readWrite,
    industry: readWrite,
    description: readWrite,
    employeeCount: readWrite,
    annualRevenue: readWrite,
    emails: unreadable,
    status: unreadable,
    phones: readWrite,
    addresses: readWrite,
    parentCompanyId: readWrite,
    ownerId: { ...readWrite, clearable: false },
  },
};
