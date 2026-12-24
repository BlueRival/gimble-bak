/** An in-memory CRM with companies, contacts and users, opened through the real core, with faults to switch on. */
import {
  Company,
  type CompanyCreate,
  type CompanyUpdate,
  Contact,
  type Crm,
  type FieldCapability,
  type JsonObject,
  type Page,
  DeletedRecord,
  Pipeline,
  User,
} from '@gimble/server';
import { type CallContext, type ObjectHandler, SignedIn } from '@gimble/server/connector';
import { openCrm } from '../../src/testkit/open-crm.js';
import { replayClock } from '../../src/testkit/replay-clock.js';
import { apply, failed, features, mockConnector, mockVersion } from './mock-connector.js';

export interface Faults {
  /** A field the CRM accepts and never stores. */
  readonly drop?: string;
  /** Search finds nothing this many times, then works. */
  readonly searchMisses?: number;
  /** Delete reports success and keeps the record. */
  readonly keepOnDelete?: boolean;
  /** listDeleted gives nothing. */
  readonly noTombstones?: boolean;
  /** Every list page names the same next cursor. */
  readonly stuckCursor?: boolean;
  /** Searches settle late: the capabilities say so. */
  readonly eventual?: boolean;
  /** Companies cannot be deleted. */
  readonly noCompanyDelete?: boolean;
  /** Contacts list only create and delete. */
  readonly bareContacts?: boolean;
  /** No user or pipeline object. */
  readonly noRefObjects?: boolean;
  /** Each of these fails every time. */
  readonly failing?: readonly ('get' | 'delete' | 'list')[];
}

interface Parser<R> {
  parse: (value: JsonObject) => R;
}

/** Records by id, shared by the test and the CRM. A record whose id is not in `contacts` is a company. */
export type Records = Map<string, JsonObject>;

const lists = { emails: [], phones: [], addresses: [], customFields: {}, status: 'active' };
const at = '2026-06-01T00:00:00Z';

function personName(record: JsonObject): JsonObject {
  const parts = [record['firstName'], record['lastName']].filter((part) => typeof part === 'string');
  return { name: parts.join(' ') || 'Unnamed' };
}

const listOf: Readonly<Record<string, string>> = { email: 'emails', phone: 'phones' };

function matches(record: JsonObject, field: string, value: string): boolean {
  const list = listOf[field];
  return list === undefined ? record[field] === value : JSON.stringify(record[list]).includes(JSON.stringify(value));
}

const broken = async () => ({
  ok: false as const,
  error: { code: 'internal' as const, message: 'Broken on purpose.', retryable: false },
});

interface Store {
  readonly records: Records;
  readonly deleted: Map<string, string>;
  readonly contacts: Set<string>;
  readonly faults: Faults;
  searches: number;
}

function stored(store: Store, input: object, derive: (record: JsonObject) => JsonObject): JsonObject {
  const entries = Object.entries(input).filter(([name]) => name !== 'customFields' && name !== store.faults.drop);
  const record: JsonObject = { ...lists, ...Object.fromEntries(entries) };
  return { ...record, ...derive(record) };
}

function page<R>(items: readonly R[], store: Store): { ok: true; value: Page<R> } {
  return { ok: true, value: store.faults.stuckCursor === true ? { items: [], nextCursor: 'same' } : { items } };
}

function memory<R>(schema: Parser<R>, store: Store, contact: boolean) {
  const { records, deleted, faults, contacts } = store;
  const derive = contact ? personName : () => ({});
  const own = () => [...records.values()].filter(({ id }) => typeof id === 'string' && contacts.has(id) === contact);
  const read = (id: string) => {
    const record = contacts.has(id) === contact ? records.get(id) : undefined;
    return record === undefined
      ? { ok: false as const, error: { code: 'not_found' as const, message: 'No such record.', retryable: false } }
      : { ok: true as const, value: schema.parse(record) };
  };
  const handler = {
    list: async () =>
      page(
        own().map((record) => schema.parse(record)),
        store,
      ),
    get: async (_ctx: CallContext, id: string) => read(id),
    create: async (_ctx: CallContext, input: object) => {
      const id = `r-${String(records.size + deleted.size + 1)}`;
      records.set(id, { ...stored(store, input, derive), id });
      if (contact) contacts.add(id);
      return read(id);
    },
    update: async (_ctx: CallContext, id: string, { changes, options }: { changes: object; options: object }) => {
      const clear = 'clear' in options && Array.isArray(options.clear) ? options.clear : [];
      const old = Object.entries(records.get(id) ?? {}).filter(([name]) => !clear.includes(name));
      records.set(id, { ...stored(store, { ...Object.fromEntries(old), ...changes }, derive), id });
      return read(id);
    },
    delete: async (_ctx: CallContext, id: string) => {
      if (faults.keepOnDelete !== true) records.delete(id);
      deleted.set(id, at);
      return { ok: true as const, value: undefined };
    },
    search: async (_ctx: CallContext, { field, value }: { field: string; value: string }) => {
      store.searches += 1;
      if (store.searches <= (faults.searchMisses ?? 0)) return page([], store);
      const found = own().filter((record) => matches(record, field, value));
      return { ok: true as const, value: { items: found.map((record) => schema.parse(record)) } };
    },
    listDeleted: async () => {
      const tombstones = [...deleted].map(([id, deletedAt]) => DeletedRecord.parse({ id, deletedAt }));
      const items = faults.noTombstones === true ? [] : tombstones;
      return { ok: true as const, value: { items } };
    },
  };
  const failing = new Set(faults.failing ?? []);
  return {
    ...handler,
    ...(failing.has('get') ? { get: broken } : {}),
    ...(failing.has('delete') ? { delete: broken } : {}),
    ...(failing.has('list') ? { list: broken } : {}),
  };
}

const writable = (requiredOnCreate = false, clearable = true): FieldCapability => ({
  readable: true,
  writable: 'always',
  requiredOnCreate,
  clearable,
});

function fieldsOf(names: readonly string[], required: string): Record<string, FieldCapability> {
  return Object.fromEntries(names.map((name) => [name, name === required ? writable(true, false) : writable()]));
}

const companyFields = fieldsOf(['name', 'domain', 'website', 'description', 'employeeCount', 'ownerId'], 'name');
const contactFields = fieldsOf(['firstName', 'lastName', 'title', 'companyId', 'emails', 'phones'], 'lastName');

const pipeline = Pipeline.parse({
  id: 'p-1',
  name: 'Sales',
  isDefault: true,
  status: 'active',
  stages: [{ id: 's-1', name: 'New', order: 0, outcome: 'open', status: 'active' }],
});
const user = User.parse({ id: 'u-1', name: 'Ada Example', status: 'active', customFields: {} });
const signedIn = SignedIn.parse({
  credentials: { kind: 'oauth', accessToken: 'a-1', attributes: {} },
  tenants: [{ tenantId: 't-1', attributes: {} }],
});

function versionOf(store: Store) {
  const consistency = store.faults.eventual === true ? { searchConsistency: 'eventual' as const } : {};
  const company: ObjectHandler<Company, CompanyCreate, CompanyUpdate> = memory(Company, store, false);
  const { delete: _delete, ...kept } = company;
  const refObjects = {
    user: { list: async () => ({ ok: true as const, value: { items: [user] } }), get: failed },
    pipeline: { list: async () => ({ ok: true as const, value: { items: [pipeline] } }) },
  };
  const contact = memory(Contact, store, true);
  const searchFields = ['email' as const, 'phone' as const];
  const companySearch = ['name' as const, 'domain' as const];
  return mockVersion({
    features: {
      company: features({ fields: companyFields, customFields: false, searchFields: companySearch, ...consistency }),
      contact: features({
        fields: contactFields,
        customFields: false,
        searchFields,
        modifiedSince: 'none',
        ...consistency,
      }),
      user: features({ fields: {}, customFields: false }),
      pipeline: features({ fields: {}, customFields: false }),
    },
    objects: {
      company: store.faults.noCompanyDelete === true ? kept : company,
      contact: store.faults.bareContacts === true ? { create: contact.create, delete: contact.delete } : contact,
      ...(store.faults.noRefObjects === true ? {} : refObjects),
    },
  });
}

/** Opens a Crm on a fresh in-memory CRM. `records` sees what the CRM holds. */
export async function memoryCrm(faults: Faults = {}, records: Records = new Map()): Promise<Crm> {
  const store: Store = { records, deleted: new Map(), contacts: new Set(), faults, searches: 0 };
  const exchange = async () => ({ ok: true as const, value: signedIn });
  const connector = mockConnector({
    auth: { apply, authorizationUrl: () => 'https://example.com/sign-in', exchange },
    versions: { v1: versionOf(store) },
  });
  const opened = await openCrm({
    connector,
    options: {},
    version: 'v1',
    setup: { source: 'test', responses: [] },
    fetch: () => Promise.reject(new Error('No request is expected.')),
    clock: replayClock(() => false),
  });
  if (!opened.ok) throw new Error(opened.message);
  return opened.crm;
}

/** A clock whose sleep moves time on at once. */
export function steppingClock(start: number) {
  let now = start;
  return {
    now: () => now,
    sleep: async (ms: number) => {
      now += ms;
    },
  };
}
