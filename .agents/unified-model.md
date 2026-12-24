# Unified model

This is the language core and every connector speak. Every type is `z.infer` of a schema below. The code here is
the design: field names, types, enums and rules are decided. The schemas are built in `packages/server/src/model/`.

## 1. Conventions

- Every object is plain, readonly data that survives `JSON.stringify` and `JSON.parse` unchanged.
- Optional fields are absent when unknown or empty, never `null`. (`exactOptionalPropertyTypes` enforces it.) The
  one place a value means "clear this" is a write, and it is spelled out (section 3.3 and section 7.3).
- The blocks below write `z.object` and `.optional()` for short. The code uses `z.strictObject` and
  `.exactOptional()`: an object with a field the schema does not name is refused, so a misspelled field is an error and
  never lost in silence, and a field is either present with a value or absent, never `undefined`.
- JavaScript callers often pass `undefined` for "not given". At the client's side of the interface, before validation,
  core drops properties whose value is `undefined`. Everything past that point sees only absent fields.
- Ids are opaque strings. A connector may compose them (for example `call:42`) when the vendor's own ids are not
  unique across what the unified model merges. Hosts never parse them.
- Money on CRM records is a decimal string plus a currency, not minor units: CRM amounts are estimates and prices
  whose precision each tenant configures, and Gimble never rounds them. `amount` keeps exactly the digits the vendor
  gave.
- Quantities, probabilities, percentages and numbers in custom fields are decimal strings, never floats.
- Calendar dates (close date, birthday) are `LocalDate` strings `YYYY-MM-DD` with no time zone.
- Moments in time (created, updated, meeting start) are `Instant` strings in UTC with a `Z` suffix.
- Read shapes and write shapes are separate schemas. Write shapes never contain ids of the record itself, versions,
  timestamps, or values the vendor computes.
- Picklist values that differ per tenant (lead status, industry, lead source, call outcome) are plain strings as the
  vendor stores them. Gimble does not invent a fixed list for them. Each is an option key of the field definition
  whose `unifiedField` names it (section 7.1), so a client reads the allowed values and their labels from
  `crm.fields.list` and never writes one into code. Where the unified model needs a fixed meaning (deal won or lost,
  task done or open), it has its own enum and the vendor's value is kept beside it.

## 2. Primitives (`model/primitives.ts`)

```ts
export const ConnectorId = z
  .string()
  .regex(/^[a-z][a-z0-9-]{1,39}$/)
  .brand<'ConnectorId'>();
export const SetupId = z.string().min(22).max(128).brand<'SetupId'>();

export const AuthorizationId = z.string().min(22).max(128).brand<'AuthorizationId'>();
export const SavedConnection = z.string().min(1).brand<'SavedConnection'>(); // opaque; section 10.2
export const SavedSetup = z.string().min(1).brand<'SavedSetup'>(); // opaque; section 10.2
export const TenantId = z.string().min(1).max(256).brand<'TenantId'>();
export const RemoteId = z.string().min(1).max(256).brand<'RemoteId'>();
export const FieldKey = z.string().min(1).max(256).brand<'FieldKey'>();

export const CurrencyCode = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .brand<'CurrencyCode'>(); // ISO 4217 alphabetic
export const CountryCode = z
  .string()
  .regex(/^[A-Z]{2}$/)
  .brand<'CountryCode'>(); // ISO 3166-1 alpha-2

// Decimal string. No exponent, no plus sign, no leading zeros except "0".
export const Decimal = z
  .string()
  .regex(/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/)
  .brand<'Decimal'>();

// YYYY-MM-DD and a real calendar date (refine rejects 2026-02-30).
export const LocalDate = z
  .string()
  .regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/) /* .refine(isCalendarDate) */
  .brand<'LocalDate'>();

// UTC instant, e.g. 2026-12-13T07:10:00Z or with milliseconds. The date and the time of day must exist.
export const Instant = z
  .string()
  .regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]{1,3})?Z$/)
  /* .refine(isCalendarDate of the date part) */ .brand<'Instant'>();

export const Money = z
  .object({
    amount: Decimal,
    currency: CurrencyCode.optional(), // absent only when the vendor and the tenant settings give no currency
  })
  .readonly();

export const RecordStatus = z.enum(['active', 'archived']);
```

- A connector converts vendor numbers to `Decimal` from the number's shortest round-trip string (`String(n)`),
  never by arithmetic. A vendor that sends amounts as JSON numbers can lose digits before Gimble sees them; where the
  vendor offers a string form, the connector asks for it.
- When a record carries no currency but the tenant has one default currency, the connector fills it from the
  tenant's settings (read once per connection and cached with the field definitions).

## 3. Shared parts (`model/shared.ts`)

### 3.1 Record parts

```ts
// Fields every vendor record carries on read.
const RecordMeta = {
  id: RemoteId,
  version: z.string().min(1).optional(), // opaque concurrency token, present only when the vendor has one
  createdAt: Instant.optional(),
  updatedAt: Instant.optional(),
  customFields: z.record(FieldKey, CustomFieldValue).readonly(), // section 7.2; {} when there are none
};

export const EmailAddress = z
  .object({
    address: z.string().min(3).max(320), // as the vendor stores it; not lower-cased on read
    kind: z.enum(['work', 'personal', 'other']),
    primary: z.boolean(),
  })
  .readonly();

export const PhoneNumber = z
  .object({
    number: z.string().min(1).max(64), // as the vendor stores it; Gimble does not reformat phones
    kind: z.enum(['work', 'mobile', 'home', 'fax', 'other']),
    primary: z.boolean(),
  })
  .readonly();

export const Address = z
  .object({
    kind: z.enum(['billing', 'shipping', 'mailing', 'other']),
    line1: z.string().optional(),
    line2: z.string().optional(),
    line3: z.string().optional(),
    city: z.string().optional(),
    region: z.string().optional(), // state, province, county
    postalCode: z.string().optional(),
    country: z.string().optional(), // as the vendor gives it
    countryCode: CountryCode.optional(), // when the vendor gives a code or the name maps without doubt
  })
  .readonly();

// A pointer to another unified record. Used for activity links and reference custom fields.
export const RecordRef = z.object({ objectType: ObjectType, id: RemoteId }).readonly();
```

- Lists of emails and phones hold at most one `primary: true` each. A vendor with fixed slots (for
  example "Email", "Mobile Phone", "Other Phone") maps each filled slot to one entry; the connector's mapping table
  says which slot is which kind. On write, entries map back to the same slots; an entry that has no free slot returns
  `validation_failed` naming it.

### 3.2 Owners

Every owned record has `ownerId?: RemoteId`, the id of a `User`. Vendors that assign records to teams or queues as
owners report those in `customFields` in version 1, and `ownerId` is absent.

### 3.3 Updates and clearing

```ts
export const DeleteOptions = z.object({ expectedVersion: z.string().min(1).optional() }).readonly();
export const UpdateOptions = z
  .object({
    expectedVersion: z.string().min(1).optional(),
    clear: z.array(z.string().min(1)).readonly().optional(), // names of standard optional fields to clear
  })
  .readonly();
// update(id, changes, options): changes is the create schema made partial. Absent means unchanged.
// A list (emails, phones, addresses, contactIds, attendees), when given, replaces the whole list.
// A name in `clear` that is also in `changes`, or that is not an optional field of that object, is validation_failed.
// An update with no changes and nothing to clear is validation_failed.
```

## 4. People and organizations

```ts
export const User = z
  .object({
    ...RecordMeta,
    name: z.string().min(1),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    email: z.string().optional(),
    status: RecordStatus, // archived = deactivated in the CRM
    timeZone: z.string().optional(), // IANA name when the vendor gives one
  })
  .readonly();
// Users are read-only in version 1: list, get, search by email.

export const Company = z
  .object({
    ...RecordMeta,
    name: z.string().min(1),
    domain: z.string().optional(), // bare host, lower case, no scheme, no "www."
    website: z.string().optional(), // as the vendor stores it
    industry: z.string().optional(), // tenant picklist value
    description: z.string().optional(),
    employeeCount: z.number().int().nonnegative().optional(),
    annualRevenue: Money.optional(),
    emails: z.array(EmailAddress).readonly(),
    phones: z.array(PhoneNumber).readonly(),
    addresses: z.array(Address).readonly(),
    parentCompanyId: RemoteId.optional(),
    ownerId: RemoteId.optional(),
    status: RecordStatus,
  })
  .readonly();
export const CompanyCreate = z
  .object({
    name: z.string().min(1),
    domain: z.string().optional(),
    website: z.string().optional(),
    industry: z.string().optional(),
    description: z.string().optional(),
    employeeCount: z.number().int().nonnegative().optional(),
    annualRevenue: Money.optional(),
    emails: z.array(EmailAddress).readonly().optional(),
    phones: z.array(PhoneNumber).readonly().optional(),
    addresses: z.array(Address).readonly().optional(),
    parentCompanyId: RemoteId.optional(),
    ownerId: RemoteId.optional(),
    customFields: CustomFieldWrite.optional(),
  })
  .readonly();

export const Contact = z
  .object({
    ...RecordMeta,
    name: z.string().min(1), // full name as the vendor shows it
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    title: z.string().optional(), // job title
    emails: z.array(EmailAddress).readonly(),
    phones: z.array(PhoneNumber).readonly(),
    addresses: z.array(Address).readonly(),
    companyId: RemoteId.optional(), // the primary company
    ownerId: RemoteId.optional(),
    birthday: LocalDate.optional(),
    status: RecordStatus,
  })
  .readonly();
export const ContactCreate = z
  .object({
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    title: z.string().optional(),
    emails: z.array(EmailAddress).readonly().optional(),
    phones: z.array(PhoneNumber).readonly().optional(),
    addresses: z.array(Address).readonly().optional(),
    companyId: RemoteId.optional(),
    ownerId: RemoteId.optional(),
    birthday: LocalDate.optional(),
    customFields: CustomFieldWrite.optional(),
  })
  .readonly()
  .refine(hasFirstOrLastName); // vendors require at least one; the message says which

export const Lead = z
  .object({
    ...RecordMeta,
    name: z.string().min(1),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    title: z.string().optional(),
    companyName: z.string().optional(), // free text: a lead is not linked to a company record
    emails: z.array(EmailAddress).readonly(),
    phones: z.array(PhoneNumber).readonly(),
    addresses: z.array(Address).readonly(),
    website: z.string().optional(),
    source: z.string().optional(), // tenant picklist value
    leadStatus: z.string().optional(), // tenant picklist value
    ownerId: RemoteId.optional(),
    converted: z.boolean(),
    convertedAt: Instant.optional(),
    convertedContactId: RemoteId.optional(),
    convertedCompanyId: RemoteId.optional(),
    convertedDealId: RemoteId.optional(),
    status: RecordStatus,
  })
  .readonly();
export const LeadCreate = z
  .object({
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    title: z.string().optional(),
    companyName: z.string().optional(),
    emails: z.array(EmailAddress).readonly().optional(),
    phones: z.array(PhoneNumber).readonly().optional(),
    addresses: z.array(Address).readonly().optional(),
    website: z.string().optional(),
    source: z.string().optional(),
    leadStatus: z.string().optional(),
    ownerId: RemoteId.optional(),
    customFields: CustomFieldWrite.optional(),
  })
  .readonly()
  .refine(hasFirstOrLastName);

export const LeadConvert = z
  .object({
    // Each target is either an existing record or a new one made from the lead. Absent deal means no deal.
    contact: z.discriminatedUnion('mode', [
      z.object({ mode: z.literal('create') }),
      z.object({ mode: z.literal('existing'), id: RemoteId }),
    ]),
    company: z.discriminatedUnion('mode', [
      z.object({ mode: z.literal('create') }),
      z.object({ mode: z.literal('existing'), id: RemoteId }),
      z.object({ mode: z.literal('none') }),
    ]),
    deal: z
      .object({
        name: z.string().min(1),
        pipelineId: RemoteId.optional(),
        stageId: RemoteId.optional(),
        closeDate: LocalDate.optional(), // capabilities say when it is required (convertRequires)
      })
      .readonly()
      .optional(), // required when convertRequires names deal
    ownerId: RemoteId.optional(),
  })
  .readonly();
export const LeadConvertResult = z
  .object({
    contactId: RemoteId,
    companyId: RemoteId.optional(),
    dealId: RemoteId.optional(),
  })
  .readonly();
```

- A vendor without a lead object omits `lead` from its capabilities. Gimble does not fake leads from contacts with
  a status.
- `convert` is one vendor call where the vendor has one. Where a vendor needs several calls, the connector makes them
  in order and, if one fails part way, returns the error with `partial` set to the ids already created (section 9),
  so the host can finish or undo.

## 5. Deals and pipelines

```ts
export const StageOutcome = z.enum(['open', 'won', 'lost']);

export const Stage = z
  .object({
    id: RemoteId,
    name: z.string().min(1),
    order: z.number().int().nonnegative(), // 0-based position in the pipeline
    outcome: StageOutcome,
    probability: Decimal.optional(), // 0 to 100 as the vendor sets it for the stage
    status: RecordStatus,
  })
  .readonly();

export const Pipeline = z
  .object({
    id: RemoteId,
    name: z.string().min(1),
    stages: z.array(Stage).readonly(), // in order
    isDefault: z.boolean(),
    status: RecordStatus,
  })
  .readonly();
// Pipelines are read-only in version 1: list and get. A vendor with one global stage list reports one pipeline.

export const Deal = z
  .object({
    ...RecordMeta,
    name: z.string().min(1),
    amount: Money.optional(),
    pipelineId: RemoteId,
    stageId: RemoteId,
    outcome: StageOutcome, // derived from the stage, or the vendor's own won/lost status
    probability: Decimal.optional(), // 0 to 100, the deal's own value when the vendor keeps one
    closeDate: LocalDate.optional(), // expected close date while open, actual close date once closed
    closedAt: Instant.optional(),
    lostReason: z.string().optional(),
    companyId: RemoteId.optional(),
    contactIds: z.array(RemoteId).readonly(), // people on the deal; the first is the primary contact
    ownerId: RemoteId.optional(),
    source: z.string().optional(),
    status: RecordStatus,
  })
  .readonly();
export const DealCreate = z
  .object({
    name: z.string().min(1),
    amount: Money.optional(),
    pipelineId: RemoteId.optional(),
    stageId: RemoteId.optional(),
    probability: Decimal.optional(),
    closeDate: LocalDate.optional(),
    lostReason: z.string().optional(),
    companyId: RemoteId.optional(),
    contactIds: z.array(RemoteId).readonly().optional(),
    ownerId: RemoteId.optional(),
    source: z.string().optional(),
    customFields: CustomFieldWrite.optional(),
  })
  .readonly();
```

- Absent `pipelineId` on create means the default pipeline. Absent `stageId` means its first open stage. A `stageId`
  that is not in the pipeline is `validation_failed`; core checks it against the cached pipelines before the
  vendor call. An archived pipeline the CRM still lists counts as known; whether a deal may go there is the CRM's
  answer.
- Moving a deal to won or lost is an update of `stageId` to a stage with that outcome. Vendors that keep won and lost
  as a status separate from the stage get both written by the connector.
- `outcome` is computed, never written by the host.

## 6. Activities

Five object types share one base: `task`, `call`, `meeting`, `note`, `email`. They are separate types because
their fields differ and hosts use them differently, even where a vendor stores several in one table.

```ts
const ActivityBase = {
  ...RecordMeta,
  subject: z.string().optional(),
  body: z.string().optional(), // plain text
  bodyHtml: z.string().optional(), // when the vendor stores rich text; never sanitized by Gimble
  ownerId: RemoteId.optional(),
  links: z.array(RecordRef).readonly(), // the company, contacts, lead and deal it belongs to
};

export const DueKind = z.enum(['date', 'instant']);

export const Due = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('date'), date: LocalDate }), // vendor keeps a date only
  z.object({ kind: z.literal('instant'), at: Instant }), // vendor keeps a moment
]);

export const Task = z
  .object({
    ...ActivityBase,
    due: Due.optional(),
    done: z.boolean(),
    completedAt: Instant.optional(),
    priority: z.enum(['low', 'normal', 'high']).optional(),
    taskStatus: z.string().optional(), // option key; `done` is the fixed meaning
  })
  .readonly();

export const Call = z
  .object({
    ...ActivityBase,
    at: Instant,
    direction: z.enum(['inbound', 'outbound']).optional(),
    durationSeconds: z.number().int().nonnegative().optional(),
    outcome: z.string().optional(), // tenant picklist value
    phone: z.string().optional(),
  })
  .readonly();

export const MeetingAttendee = z
  .object({
    email: z.string().optional(),
    name: z.string().optional(),
    ref: RecordRef.optional(), // the contact, lead or user, when the vendor links one
    response: z.enum(['accepted', 'declined', 'tentative', 'none']).optional(),
  })
  .readonly();

export const Meeting = z
  .object({
    ...ActivityBase,
    startAt: Instant,
    endAt: Instant,
    allDay: z.boolean(),
    location: z.string().optional(),
    attendees: z.array(MeetingAttendee).readonly(),
  })
  .readonly();

export const Note = z.object({ ...ActivityBase }).readonly();

export const LoggedEmail = z
  .object({
    ...ActivityBase,
    at: Instant,
    direction: z.enum(['inbound', 'outbound']).optional(),
    from: z.string().optional(),
    to: z.array(z.string()).readonly(),
    cc: z.array(z.string()).readonly(),
  })
  .readonly();
```

- Create schemas are the read schemas without `RecordMeta` fields (keeping `customFields` as `CustomFieldWrite`),
  with `links` required and non-empty, and with computed fields removed (`completedAt`).
- `email` records are emails logged on the CRM timeline. Gimble never sends email in version 1.
- A vendor that limits links (for example one person and one organization per activity) returns
  `validation_failed` naming the extra link; the object's `maxLinks` capability says the limit.
- `allDay` meetings store `startAt` at midnight UTC of the day and `endAt` at midnight UTC of the next day.

## 7. Fields and custom fields

### 7.1 Field definitions

```ts
export const FieldType = z.enum([
  'text',
  'textarea',
  'number',
  'percent',
  'money',
  'boolean',
  'date',
  'datetime',
  'enum',
  'multi_enum',
  'email',
  'phone',
  'url',
  'reference',
  'user',
  'unsupported',
]);

export const FieldOption = z
  .object({
    key: z.string(), // the stored value
    label: z.string(),
    active: z.boolean(),
    order: z.number().int().nonnegative().optional(),
  })
  .readonly();

export const FieldDefinition = z
  .object({
    objectType: ObjectType,
    key: FieldKey,
    label: z.string(),
    type: FieldType,
    custom: z.boolean(), // false for vendor standard fields
    unifiedField: z.string().optional(), // the unified field this vendor field backs, e.g. "closeDate"
    required: z.boolean(),
    readOnly: z.boolean(), // computed, formula, system, or no write permission
    options: z.array(FieldOption).readonly().optional(), // enum and multi_enum only
    referenceTo: z.array(ObjectType).readonly().optional(), // reference only, when it points at unified types
    description: z.string().optional(),
    maxLength: z.number().int().positive().optional(), // text, textarea, email, phone and url only
    decimals: z.number().int().nonnegative().optional(), // number, percent and money only
  })
  .readonly();
```

- Every field of the object appears once, standard and custom. A standard field that backs a unified field has
  `unifiedField` set and does not also appear in records' `customFields`.
- Field types the vendor has and the list above does not (geolocation, compound address, rich text with images,
  formula results of unusual types) are `unsupported`: listed here, never present in records, refused on write.
- `maxLength` is the most characters a value may have, counted in Unicode code points. `decimals` is the most digits
  after the decimal point. Each is set only when the vendor states the limit for the field, and only on the types
  listed beside it; the schema refuses it on any other type.

### 7.2 Values on read

```ts
export const CustomFieldValue = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), value: z.string() }),
  z.object({ type: z.literal('textarea'), value: z.string() }),
  z.object({ type: z.literal('number'), value: Decimal }),
  z.object({ type: z.literal('percent'), value: Decimal }), // 12.5 means 12.5 percent
  z.object({ type: z.literal('money'), value: Money }),
  z.object({ type: z.literal('boolean'), value: z.boolean() }),
  z.object({ type: z.literal('date'), value: LocalDate }),
  z.object({ type: z.literal('datetime'), value: Instant }),
  z.object({ type: z.literal('enum'), value: z.string() }), // option key
  z.object({ type: z.literal('multi_enum'), value: z.array(z.string()).readonly() }),
  z.object({ type: z.literal('email'), value: z.string() }),
  z.object({ type: z.literal('phone'), value: z.string() }),
  z.object({ type: z.literal('url'), value: z.string() }),
  z.object({ type: z.literal('reference'), value: z.object({ objectType: ObjectType.optional(), id: RemoteId }) }),
  z.object({ type: z.literal('user'), value: RemoteId }),
]);
```

- A field with no value is absent from `customFields`.
- `type` always equals the definition's `type`. Core checks it, and checks that `enum` and `multi_enum` keys exist in
  the definition's options (inactive options are allowed on read: old records keep them).
- A `reference` value whose target is not a unified type has no `objectType`. One that is given must be in the
  definition's `referenceTo`.

### 7.3 Values on write

```ts
// The variants of CustomFieldValue, and clear, which empties the field.
export const CustomFieldChange = z.discriminatedUnion('type', [
  /* ...the variants of CustomFieldValue, */ z.object({ type: z.literal('clear') }),
]);
export const CustomFieldWrite = z.record(FieldKey, CustomFieldChange).readonly();
```

- Core checks every entry against the definitions (architecture 6.2) before the connector sees it. On write,
  `enum` and `multi_enum` keys must be active options, and a field of type `unsupported` is refused with
  `unsupported`: Gimble does not write values it cannot check.
- A field with `unifiedField` set is written through that unified field. Naming it in `customFields` returns
  `validation_failed`, so one value never arrives from two places.
- One refused write lists an issue for every field that is wrong. Its code is `unsupported` when any of them has type
  `unsupported`, and `validation_failed` otherwise.
- A value longer than `maxLength`, or with more digits after the point than `decimals`, returns `validation_failed`.
  The limits are not checked on read: a record the CRM already holds is never refused for them.
- A `customFields` write changes only the keys it names.

## 8. Operations, queries, pages, capabilities

```ts
export const ObjectType = z.enum([
  'user',
  'company',
  'contact',
  'lead',
  'deal',
  'pipeline',
  'task',
  'call',
  'meeting',
  'note',
  'email',
]);

export const Operation = z.enum(['list', 'get', 'create', 'update', 'delete', 'search', 'list_deleted', 'convert']);

export const ListQuery = z
  .object({
    modifiedSince: Instant.optional(),
    cursor: z.string().min(1).optional(),
    pageSize: z.number().int().min(1).max(1000).optional(), // a hint; connectors clamp to the vendor maximum
    includeArchived: z.boolean().optional(), // default false
    fields: z.array(FieldKey).readonly().optional(), // custom fields to return; absent means all
  })
  .readonly();

export const SearchField = z.enum(['email', 'phone', 'domain', 'name']);
export const SearchQuery = z
  .object({
    field: SearchField,
    value: z.string().min(1).max(320),
    cursor: z.string().min(1).optional(),
    pageSize: z.number().int().min(1).max(200).optional(),
  })
  .readonly();

// page(item) builds z.object({ items: z.array(item).readonly(), nextCursor: z.string().min(1).optional() }).

export const DeletedRecord = z
  .object({
    id: RemoteId,
    deletedAt: Instant.optional(),
    mergedInto: RemoteId.optional(),
  })
  .readonly();

export const FieldCapability = z
  .object({
    readable: z.boolean(),
    writable: z.enum(['always', 'create_only', 'update_only', 'never']),
    requiredOnCreate: z.boolean(),
    clearable: z.boolean(),
  })
  .readonly();

export const ObjectCapabilities = z
  .object({
    operations: z.array(Operation).readonly(),
    modifiedSince: z.enum(['reliable', 'best_effort', 'none']),
    searchFields: z.array(SearchField).readonly(),
    searchConsistency: z.enum(['immediate', 'eventual']).optional(),
    customFields: z.boolean(), // the tenant can add fields to this object
    optimisticConcurrency: z.boolean(),
    // One entry per unified field of the object, keyed by its name in the schemas above. Every field is listed.
    fields: z.record(z.string(), FieldCapability).readonly(),
    // Activities only: the most links of each type one record can hold. An absent type has no limit; 0 means none.
    maxLinks: z.partialRecord(ObjectType, z.number().int().nonnegative()).readonly().optional(),
    deletion: z.enum(['recoverable', 'permanent']).optional(), // present when `delete` is supported
    deletedWindowDays: z.number().int().positive().optional(), // how far back listDeleted reaches
    dueKinds: z.tuple([DueKind], DueKind).readonly().optional(), // tasks only: the kinds of due a write may give
    timePrecision: z.enum(['day', 'minute']).optional(), // activities only: the unit every moment written falls on
    convertRequires: z
      .array(z.enum(['deal', 'deal.closeDate']))
      .readonly()
      .optional(), // leads only: deal when every conversion makes a deal
  })
  .readonly();

export const Capabilities = z
  .object({
    objects: z.partialRecord(ObjectType, ObjectCapabilities).readonly(),
    changes: ChangeKinds.optional(), // what `changes.watch` can report; absent when there is nothing
  })
  .readonly();

export const ChangeKind = z.enum(['created', 'updated', 'deleted', 'restored', 'merged']);
export const ChangeKinds = z.partialRecord(ObjectType, z.array(ChangeKind).min(1).readonly()).readonly();

// One record that changed at the CRM (architecture section 9). It never holds the record's data.
export const RecordChange = z
  .object({
    tenantId: TenantId,
    objectType: ObjectType,
    id: RemoteId,
    change: ChangeKind,
    mergedInto: RemoteId.optional(), // present when `change` is merged, and only then
    at: Instant.optional(), // absent when the CRM does not say
  })
  .readonly();
```

- Capabilities belong to one connection. They are data a program can act on; there is no free text in them. An object
  that is absent supports nothing. A limit that cannot be expressed here is a spec question, not a comment.
- After `delete` succeeds, `get` returns `not_found` and `list` leaves the record out, on every connector. `deletion`
  says whether a person can still restore it in the CRM. `listDeleted` reports both kinds.
- `search` on `user` supports `email` only.
- `dueKinds` lists the kinds of `due` a task write may give, because a CRM keeps either a date or a moment. Core
  refuses a write whose `due` is of another kind with `validation_failed` on `due`, before the connector is called.
  Absent means any kind.
- `timePrecision` is the unit, in UTC, that a connection keeps the moments of an activity to: `day` for a CRM that
  keeps only the date of a call, `minute` for one that keeps hours and minutes. Core refuses a write whose `at`,
  `startAt`, `endAt` or instant `due.at` is not on a whole unit with `validation_failed` on that path, before the
  connector is called, so nothing is rounded without the caller knowing. Absent means any moment.
- A field the schema requires on a write but the connection cannot hold (a meeting's `allDay` or `attendees` on a
  CRM without them) is listed as `writable: 'never'` and `readable: false`. A write may still give it at its empty
  value, `false` or an empty list, and core lets that through; any other value is `unsupported`. A read gives the
  empty value.

## 9. Errors and results

```ts
export const ErrorCode = z.enum([
  'validation_failed', // the caller's input does not match the unified schema or the tenant's fields
  'unsupported', // this connection does not offer this operation or field (capabilities say so)
  'auth_required', // the user must sign in again (architecture 3.4)
  'permission_denied', // authorized, but the user's role, profile or the granted scopes do not allow it
  'plan_restricted', // the vendor edition or plan does not allow it (for example no API access)
  'not_found',
  'conflict', // stale expectedVersion
  'duplicate', // the vendor's duplicate rules refused the record; duplicateOf when known
  'rejected', // the CRM refused the write for a business rule (validation rule, locked record)
  'rate_limited', // short-term limit; retryAfterMs when known
  'quota_exhausted', // daily or monthly quota; retryAfterMs when known
  'unavailable', // CRM outage, 5xx, network failure, or the application's update function failed
  'timeout',
  'aborted', // the caller's abort signal fired, or the handle was closed
  'response_invalid', // the CRM's response could not be understood
  'internal', // a bug in Gimble or a connector
]);

export const CrmError = z
  .object({
    code: ErrorCode,
    message: z.string().min(1), // plain sentence for the host developer
    retryable: z.boolean(),
    retryAfterMs: z.number().int().nonnegative().optional(),
    reference: z.string().min(1), // random id; finds the matching operator diagnostic
    connectionId: z.string().optional(), // the application's own id, as passed to connect
    operation: z.string().optional(), // e.g. "deal.create"
    issues: z
      .array(z.object({ path: z.string(), message: z.string() }).readonly())
      .readonly()
      .optional(),
    duplicateOf: z.array(RemoteId).readonly().optional(),
    partial: z.array(RecordRef).readonly().optional(), // records a multi-call operation created before it failed
  })
  .readonly();
```

- `message` and `issues` never contain the vendor's name, codes or text. Paths in `issues` name unified fields, field
  keys or setup inputs. A vendor rule that points at a field is reported as that field's path.

`Result<T>` is defined in `architecture.md` section 7. Helpers `ok(value)` and `err(error)` live in `model/result.ts`.

## 10. Setup steps and saved values

### 10.1 Setup steps (client view)

```ts
export const InputField = z
  .object({
    key: z.string().min(1),
    label: z.string().min(1),
    help: z.string().optional(),
    type: z.enum(['text', 'secret', 'url', 'choice']),
    required: z.boolean(),
    // choice only
    options: z
      .array(z.object({ value: z.string(), label: z.string() }).readonly())
      .readonly()
      .optional(),
  })
  .readonly();

export const SetupStep = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('form'),
      setupId: SetupId,
      setup: SavedSetup,
      fields: z.array(InputField).readonly(),
    })
    .readonly(),
  z.object({ kind: z.literal('redirect'), setupId: SetupId, setup: SavedSetup, url: z.string() }).readonly(),
  z.object({ kind: z.literal('ready'), connection: SavedConnection }).readonly(),
]);
```

- Labels and help are text for a person, and may name the vendor's own screens ("your company domain"). Programs use
  only `key`, `type`, `required` and `options`.
- A `secret` input is never logged, put in an error or returned in readable form. It may be inside `setup` and
  `connection`, which the application keeps as secrets.

### 10.2 What is inside a saved value (core only)

`SavedConnection` is base64url of the JSON of `ConnectionData`, and `SavedSetup` the same of `SetupData`. Neither schema
is exported. The application gets the strings, and the operator can read a `ConnectionSummary`.

```ts
export const Credentials = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('oauth'),
      accessToken: z.string().min(1),
      accessTokenExpiresAt: Instant.optional(), // absent when the vendor does not say; core then refreshes on 401 only
      refreshToken: z.string().min(1).optional(),
      refreshTokenExpiresAt: Instant.optional(),
      scopes: z.array(z.string()).readonly().optional(),
      // Connector-owned values the connector needs to call the vendor (instance URL, API domain, region).
      // The connector validates them with its own schema.
      attributes: z.record(z.string(), z.string()).readonly(),
    })
    .readonly(),
  z
    .object({
      kind: z.literal('api_key'),
      apiKey: z.string().min(1),
      attributes: z.record(z.string(), z.string()).readonly(),
    })
    .readonly(),
]);

export const TenantSummary = z
  .object({
    tenantId: TenantId,
    name: z.string().optional(),
    attributes: z.record(z.string(), z.string()).readonly(), // connector-owned, e.g. instance URL
  })
  .readonly();

// `operations` limits a rule to requests whose HttpRequest.operation is in the list, such as "contact.search" (for
// example a vendor's search endpoints with their own lower limit). Absent: the rule applies to every request of the
// connection. `credentialKinds` limits a rule to connections whose credentials are of one of those kinds, for a vendor
// that sets different limits for OAuth grants and API keys. Absent: the rule applies whatever the credentials.
const LimitScope = {
  scope: z.enum(['tenant', 'grant', 'app']),
  operations: z.array(z.string().min(1)).readonly().optional(),
  credentialKinds: z
    .array(z.enum(['oauth', 'api_key']))
    .readonly()
    .optional(),
};
export const LimitRule = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('rate'),
    ...LimitScope,
    limit: z.number().int().positive(),
    windowMs: z.number().int().positive(),
  }),
  z.object({ kind: z.literal('concurrency'), ...LimitScope, limit: z.number().int().positive() }),
  z.object({ kind: z.literal('daily_quota'), ...LimitScope, limit: z.number().int().positive() }),
]);

export const ConnectionData = z
  .object({
    format: z.literal(1),
    connectorId: ConnectorId, // must match the connector passed in; a mismatch is refused
    connectorVersion: z.string().min(1), // architecture 3.7
    tenant: TenantSummary,
    limitsOverride: z.array(LimitRule).readonly().optional(),
    authorizationId: AuthorizationId, // random; new at each sign-in
    revision: z.number().int().nonnegative(), // plus one at each refresh
    credentials: Credentials,
  })
  .readonly();

export const ConnectionSummary = z
  .object({
    connectorId: ConnectorId,
    connectorVersion: z.string().min(1),
    tenantId: TenantId,
    tenantName: z.string().optional(),
    limits: z.array(LimitRule).readonly(), // the override, or the connector's own
  })
  .readonly();

export const SetupData = z
  .object({
    format: z.literal(1),
    connectorId: ConnectorId, // as in ConnectionData
    setupId: SetupId,
    returnUrl: z.string(),
    restarts: z
      .object({
        // set when startSetup is given a connection
        tenantId: TenantId,
        connectorVersion: z.string().min(1),
        limitsOverride: z.array(LimitRule).readonly().optional(),
      })
      .readonly()
      .optional(),
    waitingFor: z.enum(['inputs', 'return', 'account']),
    attributes: z.record(z.string(), z.string()).readonly(), // from the connector's setup plan; may hold secrets
    pkceVerifier: z.string().optional(),
    signedIn: z
      .object({
        // while the user chooses an account
        credentials: Credentials,
        tenants: z.array(TenantSummary).readonly(),
      })
      .readonly()
      .optional(),
    expiresAt: Instant,
  })
  .readonly();
```

- Every URL the connector builds from `attributes` is checked against the connector's `allowedHosts`
  (`connector-contract.md`), so a saved value that was tampered with cannot send a token to another host.

## 11. What is not in version 1

Custom objects, products, price books and deal line items, quotes, files and attachments, sending email, sequences
and cadences, campaigns and marketing lists, tickets and cases, territories, teams and queues as owners, many to
many links between contacts and companies, record merging through Gimble, bulk and async export APIs,
and creating or changing field definitions. Each is a later design decision, made in this file before any code.
The roadmap places the ones already planned.
