# Connector decisions

Per-vendor decisions made for version 1. The research behind them, with source URLs, is in `vendors/`. Every fact
below must be confirmed against the vendor's official docs before it is coded (AGENTS.md, "Read the vendor's
manual"). Items under "Unsettled" are settled by sandbox calls during that connector's milestone; until settled, the
feature that depends on one is reported as not done. It may still be built when the docs state the specific
(`roadmap.md`, the exception for connectors).

Default limits below are starting values in each manifest. The operator overrides per connection.

Words used below: `apiBase` is the address the connector's own code builds its requests on; it is private to the
connector. A "README note" is text for operators in the connector's README, never a run-time value. "Pinned in one
constant" means one constant per connector version (architecture section 3.7). Each connector starts with one version.

Rules that hold for every connector:

- Activity objects that a vendor stores in one table with a type field (a task row that is a call) are split by that
  field into the unified types. A row whose type matches no unified type is not returned by any list.
- Search that the vendor serves from a search index, not from the record store, is declared `eventual`. When one
  object's search fields are served by both kinds, the object declares `eventual`.
- An owner that is a queue, team or group is not a `User`: `ownerId` is absent and the owner goes into
  `customFields` (unified model section 3).
- Every object that supports `delete` declares `deletion` (`recoverable` or `permanent`), and every object declares its
  per-field capabilities. Both are written from the vendor's reference during that connector's milestone.
- A deleted-records window shorter than the caller's `since` returns `validation_failed` naming the window. It never
  returns a partial list as if it were complete.

## 1. Salesforce (`salesforce`)

- Notes: `vendors/salesforce.md`.
- API: REST API, version pinned in one constant (`v67.0` at the time of writing); changing it is a reviewed change.
  Lead conversion is the one call outside REST (see Objects).
- Auth: OAuth 2.0 authorization code with PKCE (S256) through an external client app; connected apps can no longer
  be created. `tenancy: one_per_grant`. The org id is `tenant.tenantId`. The org's My Domain URL from the token
  response is stored in `credentials.attributes.instanceUrl`, and every call goes to it. `apiBase` is
  `<instanceUrl>/services/data/<version>`. Revoke endpoint exists. `refreshTokenRotation: 'unknown'` until settled.
- Environments: a factory option `loginHost`, default `login.salesforce.com`; sandboxes use the sandbox login host
  (unsettled, below).
- allowedHosts: `login.salesforce.com`, the sandbox login host once settled, `*.my.salesforce.com`.
- Objects:
  - user: `User`, read only.
  - company: `Account`. Person accounts (an account that is also a person) are returned as companies, with the
    person fields in `customFields`; they are not returned as contacts in version 1. Every field describe gives
    that has no unified home is in `customFields`, standard fields included. `Phone` is the one work number and
    `Fax` the one fax number; `Billing...` and `Shipping...` fields are the one billing and one shipping address; a
    write with any other kind, or two of one kind, is `validation_failed`. An account has no status, so `status` is
    not readable. `domain` is read from `Website`. Records are read with a SOQL query, a get by `WHERE Id = '<id>'`,
    so a get reads the same columns as a list, relationship fields included. A create or update is read back the same
    way, since the vendor answers with the id only.
  - contact: `Contact`. `companyId` from `AccountId`, the primary account only. `name` is `Name`, read only;
    `LastName` is required on create. One email (`Email`, kind `other`); `Phone` is `work` and primary,
    `MobilePhone` `mobile`, `HomePhone` `home`, `OtherPhone` `other`, `Fax` `fax`; `Mailing...` and `Other...` fields
    are the one mailing and one other address. A written list sets every field of its kind and empties the kinds it
    leaves out; two of one kind, or another kind, is `validation_failed`. `birthday` from `Birthdate`. Fields with no
    unified home are in `customFields`, standard ones included; status is not readable; reads and read-backs are
    SOQL queries, as for companies.
  - lead: `Lead`. The query also reads `Owner.Type`: when it is not `User`, `ownerId` is absent and the owner id is
    in `customFields.owner_queue`, a read-only `text` field that Gimble adds to the lead's definitions (the key HubSpot
    uses). `name` is `Name`, read only; `lastName` (`LastName`) and `companyName` (`Company`) are required on create
    and cannot be cleared, nor can `leadStatus` (`Status`) or `ownerId`. `website` from `Website`, `source` from
    `LeadSource`. One email (`Email`, kind `other`); `Phone` is `work` and primary, `MobilePhone` `mobile`, `Fax`
    `fax`; the address fields with no prefix (`Street`, `City`, ...) are the one address, kind `other`. `converted`
    from `IsConverted`; `convertedCompanyId`, `convertedContactId` and `convertedDealId` from `ConvertedAccountId`,
    `ConvertedContactId` and `ConvertedOpportunityId`, all read only. `convertedAt` is not readable: `ConvertedDate`
    is a date, not an instant, and stays in `customFields`. Status is not readable.
  - deal: `Opportunity`. `contactIds` from `OpportunityContactRole`, read in the same query by the subquery `(SELECT
ContactId, IsPrimary FROM OpportunityContactRoles)`, the primary contact first; the order of the other contacts is
    the CRM's. The opportunity's `ContactId` (read only, the primary contact) is not mapped to `contactIds`, so it is a
    custom field value, like the other standard fields with no unified field. Writing `contactIds` makes the deal's
    contact roles match the list, the first one primary, in one `POST composite` call with `allOrNone: true` and
    `collateSubrequests: false`, so a write that fails rolls back whole and never stops halfway: there is no `partial`.
    A create sends the opportunity, then one `composite/sobjects` create of the roles, which name the new opportunity by
    the reference `@{record.id}`. An update first reads the deal's roles (`Id`, `ContactId`, `IsPrimary`), then sends
    the opportunity's `PATCH`, a `composite/sobjects` delete of the roles whose contact left the list, a
    `composite/sobjects` update of `IsPrimary` on kept roles whose flag changes (the old primary first), and a
    `composite/sobjects` create of the new roles, each only when it has rows. A kept role keeps its `Role`. Clearing
    `contactIds` deletes every role. A write that would create or delete more than 200 roles at once (the limit of one
    `composite/sobjects` call) is `validation_failed` before any call. The composite call answers 200 even when it
    fails: `classify` finds the subrequest whose error is not `PROCESSING_HALTED` or
    `ALL_OR_NONE_OPERATION_ROLLED_BACK`, and classifies it by its status and code as any other answer. A write with no
    `contactIds` sends the opportunity alone, as before. `outcome` from the opportunity's `IsClosed` and `IsWon`, which
    follow its stage. `stageId` is `StageName`, `name` `Name`, `closeDate` `CloseDate` (both required on create and not
    clearable), `amount` `Amount`, `probability` `Probability`, `companyId` `AccountId`, `ownerId` `OwnerId`, `source`
    `LeadSource`. `pipelineId` is always the one pipeline and is not sent. A create with no stage reads the stages and
    starts the deal in the first open one; with none open it is `validation_failed`. `amount` is read only when the
    opportunity has line items (the vendor ignores writes to it then): an update that changes or clears it first reads
    `HasOpportunityLineItem`, and a write returns `validation_failed`. `lostReason` and `closedAt` are not readable:
    there is no standard field for either, and `CloseDate` is a date. Status is not readable.
  - pipeline: one pipeline per sales process. Until reading sales processes is settled, one pipeline with id
    `default`, named "Opportunity stages", with every active `OpportunityStage` in `SortOrder`, read in one query (more
    than one page is `unsupported`), and a README note saying so. A stage's id is its `ApiName`, the value an
    opportunity's `StageName` holds; its name is `MasterLabel`; its probability is `DefaultProbability`.
  - task: `Task` rows matching `(TaskSubtype = null OR TaskSubtype != 'Call')`, with the null branch written out
    because the SOQL reference does not say whether `!=` matches null. Every query, read-back, update and delete is
    limited to those rows: an update or a delete first runs `SELECT Id FROM Task WHERE Id = ... AND <filter>`, and
    no row is `not_found`. `subject` is `Subject`, `body` `Description`, `due` `ActivityDate` (`dueKinds: ['date']`;
    an instant is `validation_failed`), `taskStatus` `Status`, `priority` `Priority` (`High`, `Normal`, `Low`; any
    other value is left out), `completedAt` `CompletedDateTime` (read only). `ownerId` is `OwnerId`, read only when
    `Owner.Type` is `User`. Links: `WhoId` is a contact or a lead and `WhatId` a company or a deal, chosen by
    `Who.Type` and `What.Type`; links to other objects are left out on read, and a write with more than one of each
    is `validation_failed`. A write of links sends both fields, null for the one left out. `done` is `IsClosed`,
    which the vendor sets from the status and which no one can write, so the features declare `done` written
    through `taskStatus` (connector contract section 2). A write that gives `done` reads the `TaskStatus` rows
    (`ApiName`, `IsClosed`, `IsDefault`, in `SortOrder`) and sends the given `taskStatus` when it agrees with `done`,
    or else the default status that agrees, or the first one when the default does not; a `taskStatus` that
    disagrees with `done` is `validation_failed`, and an account with no fitting status is too.
    Unsettled: whether `!=` matches null; whether `Status` holds the `ApiName` of a `TaskStatus` row; Shared
    Activities (`TaskWhoIds`, more than one person per task); recurring tasks, whose `ActivityDate` cannot be set;
    links to `What` objects other than accounts and opportunities.
  - call: `Task` rows matching `TaskSubtype = 'Call'`, limited as for tasks. `subject` is `Subject`, `body`
    `Description`, `ownerId` `OwnerId` (as for tasks), `at` `ActivityDate` as midnight UTC (`timePrecision: 'day'`;
    a call with no `ActivityDate` reads the UTC day of `CreatedDate`), `direction` `CallType` (`Inbound`,
    `Outbound`; `Internal` is left out), `durationSeconds` `CallDurationInSeconds`, `outcome` `CallDisposition` (free
    text of 255 characters). Links as for tasks. `phone` and `bodyHtml` are not declared. A create sends
    `TaskSubtype: 'Call'`, which cannot be updated, and a closed `Status`, the default closed `TaskStatus` row or the
    first closed one, because a logged call has happened; an account with no closed status is `rejected`. `Status`,
    `Priority`, `IsClosed` and `CompletedDateTime` are custom fields of a call. Unsettled: whether the call fields
    exist in an org without Salesforce CRM Call Center, where the reference says they are available; whether a call
    logged in the vendor's interface sets `ActivityDate`.
  - meeting: `Event`. `subject` is `Subject`, `body` `Description`, `location` `Location`, `ownerId` `OwnerId` (as
    for tasks), links as for tasks. A meeting that is not all day reads `startAt` from `StartDateTime` (else
    `ActivityDateTime`) and `endAt` from `EndDateTime` (else the start plus `DurationInMinutes`). An all-day meeting
    (`IsAllDayEvent`) reads `startAt` as midnight UTC of `ActivityDate` and `endAt` as midnight UTC of the day after
    `EndDate` (else one day after the start). A write that changes `startAt`, `endAt` or `allDay` first reads the
    meeting, fills in what the change leaves out (an end not given keeps the meeting's length), and sends the whole
    timing: `IsAllDayEvent`, then `StartDateTime` and `EndDateTime`, or for an all-day meeting `ActivityDate` and
    `DurationInMinutes` of 1440 a day. An all-day start that is not midnight UTC, or an end that is not whole days
    after it, is `validation_failed`. `bodyHtml` and `attendees` are not declared: attendees are `EventRelation` rows,
    and whether `IsInvitee` can be queried in an org without Shared Activities is unsettled. Unsettled: whether the
    vendor updates `ActivityDate`, `ActivityDateTime` and `DurationInMinutes` when only `StartDateTime` and
    `EndDateTime` are sent; whether `DurationInMinutes` of an all-day meeting counts 1440 a day; what time of day
    `StartDateTime` holds for an all-day meeting; group events and event series.
  - note: `Note`; the newer `ContentNote` is unsettled. `subject` is `Title`, which the vendor requires, `body` is
    `Body`, `ownerId` is `OwnerId` (always a user). `ParentId` is the one link: an account is a company, and a contact,
    lead or opportunity is itself (`Parent.Type` says which; any other parent is left out). The vendor sets `ParentId`
    only on create, so `links` is `create_only` and a note is created with exactly one link. `IsPrivate` is in
    `customFields`. `bodyHtml` is not declared. Deletion is recoverable.
  - email: `EmailMessage`, which the vendor offers only in orgs with Email-to-Case or Enhanced Email. Drafts (`Status`
    `5`) are left out. `subject` is `Subject`, `body` is `TextBody`, `bodyHtml` is `HtmlBody`, `from` is `FromAddress`,
    `at` is `MessageDate` (`CreatedDate` when a row has none). `direction` is `Incoming`: true is `inbound`, false is
    `outbound`. The vendor lets an update of a sent email change only `IsExternallyVisible` and custom fields, so every
    unified field is `create_only` and not clearable, and an update sends `customFields` only (core lists it when the
    org has a custom field that can be written). A new email is created with `Status` `3` (Sent), the one status the
    vendor allows outside a case. There is no owner: `ownerId` is not readable. `RelatedToId` is the one link: an
    account is a company, an opportunity is a deal (`RelatedTo.Type` says which; any other record is left out). `to` and
    `cc` are not readable or writable: the docs call `ToAddress` and `CcAddress` "a string array" in a string field
    without saying how addresses are separated, which is unsettled; the contacts and leads an email involves are its
    `EmailMessageRelation` rows, also unsettled (#247). `listDeleted` works as for the other objects. Deletion
    is recoverable.
  - Lead conversion: the vendor documents it as the SOAP `convertLead` call. The connector sends it as a `text`
    body with the SOAP envelope, on the same host and token. `convert` stays undeclared until a sandbox call proves it.
- Sync: SOQL filtered on `SystemModstamp` at whole seconds (`modifiedSince: best_effort`: the vendor documents that
  `SystemModstamp` does not capture every field change). Lists page with `nextRecordsUrl`, 2,000 rows
  at most per page.
- Deletes: the deleted endpoint per object, 15 days back at most (`deletedWindowDays: 15`; shorter when the recycle bin
  is emptied: a README note says so). `mergedInto` from `MasterRecordId`, read through `queryAll` for the deleted ids.
  The endpoint has no pages and no order, so each page reads it whole from `since` to the start of the next minute (it
  ignores seconds), sorts by deletion time and id, and gives 200; the cursor names the last deletion given. An
  `earliestDateAvailable` after `since` is `validation_failed` on `since`. For an object that holds several kinds of
  record (tasks and calls, emails and drafts), a `queryAll` with the kind's condition keeps the rows of the kind; a row
  the recycle bin no longer holds is kept.
- Search: email by SOQL equality (`immediate`); phone by SOSL in phone fields, then filtered exactly by core's
  normalizer (`eventual`, so contact and lead declare `eventual`); company domain by SOQL `LIKE` on `Website`, with the
  normalized domain anywhere in it and `%` and `_` escaped, filtered by the domain normalizer; names by SOQL equality,
  filtered by the name normalizer, because SOQL compares text without case. Built so far: companies by name and domain, contacts, leads and users by
  email, deals by name, all `immediate`; phone is not built, and contact and lead become `eventual` with it.
- Concurrency: `optimisticConcurrency: false` until `If-Match` on record updates is settled.
- Custom fields: describe per object. The key is the field's API name (custom names end in `__c`). Picklist values
  come from describe and become `FieldOption`s.
- Money: `currency` fields with `CurrencyIsoCode` when the org has multi-currency; otherwise the org's currency from
  `TenantSettings.defaultCurrency`. A write whose amounts name a currency sends it as `CurrencyIsoCode` when describe
  lists that field: Salesforce converts the record's other amounts and takes the amounts of the same call in the new
  currency (Object Reference, Field Types, Currency). The amounts of one write must name one currency. Without
  `CurrencyIsoCode`, only `defaultCurrency` can be named.
- Limits: `daily_quota` per tenant from the edition (15,000 for Developer Edition; production orgs vary by licenses, so
  the host sets it); `concurrency` per tenant 25 (5 on Developer Edition), which the vendor counts only for requests
  over 20 seconds, so it is a safe upper bound. Quota readings from the limit info response header. `crm.limits()`
  may also read the limits resource.
- Errors: a JSON array of `{ errorCode, message, fields }`. `REQUEST_LIMIT_EXCEEDED` (403) is `quota_exhausted`.
  `API_DISABLED_FOR_ORG` is `plan_restricted`.
- Settled from the docs: the access token lasts the app's session timeout and the token response gives no lifetime;
  the id URL holds the org id then the user id; revoke takes `token`, and a refresh token revokes its access tokens.
- Unsettled: sandbox login host and sandbox My Domain pattern; refresh token lifetime, rotation and admin policies; PKCE
  required or optional; whether one token can reach more than one org; the currency of a single-currency org
  (`TenantSettings.defaultCurrency` is absent until settled); validation, duplicate and permission error codes
  (`DUPLICATES_DETECTED` expected); duplicate rule header default; `If-Match` on record PATCH; Retry-After on limit
  errors; the limit info header format; `convertLead` over SOAP with an OAuth token; sales processes per record type;
  `Note` versus `ContentNote`; that `StageName` holds a stage's `ApiName` and not its `MasterLabel`; the shape of an
  empty contact role subquery (read as no contacts whether it is `null` or an empty list) and whether it pages past its
  first rows; whether a composite reference such as `@{record.id}` works inside an sObject Collections body; how person
  accounts appear on `Contact` queries; whether describe gives a percent field's scale as its decimals; how long a SOQL
  query or a `fields` list may grow before a request is refused.

## 2. HubSpot (`hubspot`)

- Notes: `vendors/hubspot.md`.
- API: the date-versioned paths (`/crm/objects/2026-09/...`, `/crm/properties/2026-09/...`,
  `/crm/pipelines/2026-09/...`), version pinned in one constant. The older `v3` and `v4` paths are not used.
- Auth: two grant kinds.
  - `authorization_code` for an app many accounts install. Authorize at `app.hubspot.com`, tokens at
    `api.hubspot.com/oauth/2026-09/token` (form body). Access tokens last 30 minutes. The vendor says a `401` is not a
    reliable sign of expiry, so core's refresh before expiry is the main path and the `401` retry is the fallback.
    `pkce: false` (not documented). `refreshTokenRotation: 'unknown'`: keep whatever refresh token comes back.
    Revoke endpoint exists.
  - `api_key` for a private app's static token or a service key: the host connecting its own account.
    `verifyApiKey` calls the account details endpoint.
  - Default scopes: `oauth`, `crm.objects.companies.read`, `crm.objects.companies.write`, `crm.objects.owners.read`,
    `sales-email-read`. Each endpoint's reference lists the scopes it accepts, any one of them enough. The companies scopes are accepted by
    the company, contact, deal, lead, note, task, call, meeting and association endpoints; the owners endpoints accept
    only the owners scope among those an app would hold. Emails, their properties included, need `sales-email-read`: a
    key without it got 403 for both, and 200 for every other object (settled 2026-12-23). A new object adds its scope here only when none of these is
    accepted.
- Tenancy: `one_per_grant`. `tenant.tenantId` is `portalId` from account details, read after every sign-in, so both
  grant kinds take it from the same place. `TenantSettings` from account details: `companyCurrency`,
  `additionalCurrencies` (multi-currency when non-empty), `timeZone`.
- allowedHosts: `api.hubapi.com`, `api.hubspot.com`. `apiBase` is `https://api.hubapi.com`.
- Objects:
  - user: owners (`/crm/owners/2026-09`), read only. `User.id` is the owner id, because records reference owners by
    owner id (`hubspot_owner_id`), not by user id. Deactivated owners come from `archived=true`: `list` with
    `includeArchived` reads them after the active owners, and `get` looks there when no active owner has the id.
    Queue owners are left out, so a page can hold fewer users than asked for. Pages are at most 100, the documented
    default, because no maximum is stated. `name` is first and last name, else the email, else the id. Search: email
    only, on the owners `email` filter with the normalized address, then the normalized `email` compared. No changes
    since a time and no custom fields: owners have no properties.
  - Queue owners: each object with `hubspot_owner_id` (company, contact, note, task, call, meeting, email) gets one more
    field definition, key `owner_queue`, type `enum`, read only, not custom, with the account's active queues as options
    (key: the owner id; label: first and last name joined, else the id). The field loader reads them from the owners
    list, all pages, each time it loads the properties, so they are cached and refreshed with the definitions. A record
    whose `hubspot_owner_id` is one of those options has no `ownerId`, and `customFields.owner_queue` holds the queue's
    id. The field is never asked for as a property. An account with its own property named `owner_queue` gets no queue
    field, and its queues show as `ownerId`. A queue made after the definitions were loaded shows as `ownerId` until
    they are loaded again.
  - company: `companies`. `name` falls back to the domain, then the id, when the record has none.
    `parentCompanyId` (`hs_parent_company_id`) is written as the association
    "Child to parent company" (type id 14); an update gives it back as written, because the property can lag behind. `emails`
    is not readable: a company has no email property. One phone (`phone`) and one address (the seven address
    properties); a write with more is `validation_failed`, an empty list empties them, and a written address replaces
    all seven properties. `status` is always `active`; archived companies are not listed. Revenue in a currency other
    than the account's is `validation_failed`.
  - contact: `contacts`. `name` is the first and last name, else the email, else the id; it is read only. One email
    (`email`, kind `other`); `hs_additional_emails` is not read, because its format is not documented. Phones: `phone`
    is `work` and primary, `mobilephone` is `mobile`, `fax` is `fax`; a written list sets all three and empties the
    kinds it leaves out, and a second number of one kind, or another kind, is `validation_failed`. One address
    (`address`, `city`, `state`, `zip`, `country`), as for companies. `companyId` is the primary company association
    (category `HUBSPOT_DEFINED`, type 1), from one batch association read per page (v4 `batch/read`,
    `contacts` to `companies`); a contact with no primary company has none. Clearing it
    takes that type away; when the company is the only one linked, the link itself is removed, because HubSpot marks the
    only company as primary again within a second (settled 2026-12-24, the same for deals). Create does not read it, so a create that
    worked is never reported as failed. `birthday` is not readable until the
    property that holds it is confirmed (unsettled, below).
  - lead: `leads`, a separate object that HubSpot creates only with an association to an existing contact. `name` is
    `hs_lead_name`, read only, else the contact's name, else the id; `leadStatus` is `hs_lead_label`. The person
    fields (`firstName`, `lastName`, `title`, `emails`, `phones`, `addresses`) live on the lead's primary contact
    (category `HUBSPOT_DEFINED`, type 578) and follow the contact rules; they are read with one batch association
    read and one contacts `batch/read` per 100 contacts per page. Create makes the contact, then the lead with
    `hs_lead_name` set to the contact's name and associated to it as primary contact; if the lead is refused, the
    failure's `partial` names the contact. Update writes the person fields to the primary contact, then the lead's
    own fields to the lead, or reads the lead back when none changed; a lead with no primary contact is
    `not_found`. Search is by name, `hs_lead_name` `EQ`. `ownerId`, `companyName`, `website`, `source` and the
    conversion fields are not readable; `converted` reads as false. `convert` is not declared (no documented
    conversion). The companies scopes cover leads: the lead reference pages list them as alternatives to the leads
    scopes.
  - deal: `deals`. `dealname` is `name`, `amount` is `amount`, `pipeline` and `dealstage` are `pipelineId` and `stageId`,
    `hubspot_owner_id` is `ownerId`. `companyId` is the primary company (type id 5) and `contactIds` every contact (type
    id 3), read from associations. `closedate` is a moment:
    `closeDate` is its day in the time zone of the account, and a write sends noon of that day there. `closedAt` is the
    same moment on a won or lost deal. `outcome` is that of the deal's stage, so each page of deals also reads the
    pipelines; a stage the account no longer has reads as `open`, and a deal without a stage has the stage id `none`. A
    create without a stage goes to the first open stage of its pipeline, and a write that moves a deal sends both the
    pipeline and the stage. `deal_currency_code` is not in the vendor's reference, so it is used only when it is among
    the account's field definitions; without it, an account with several currencies reads amounts without a currency,
    and a write in another currency than the account's is `validation_failed`. `probability`, `lostReason` and `source`
    are not declared: the reference does not name their properties. Search is by name, `dealname` `EQ`. The deal pages
    list the companies scopes as alternatives to the deals scopes.
  - Links in an update (`relink.ts`): the fields are written first, or the record is read when there are none, so a
    missing record is `not_found` before any link changes. Then the associations of the record are read and changed, and
    the record is read again. For links to many (a deal's contacts, an activity's `links`) the missing ones are made
    with `batch/create` and the others removed with `batch/archive`; those that stay keep their labels. For one primary
    record (a contact's or deal's company, a company's parent) the mark is taken from the old one with
    `batch/labels/archive`, which leaves it linked, and given to the new one together with the labels it has, because
    `batch/create` replaces the labels of an existing association. A `207` with errors is `validation_failed`. A failure
    part way has no `partial`, which names created records only; the same update sent again finishes the change.
  - pipeline: the Pipelines API for deals (`0-3`), one answer without pages. A stage's `probability` is
    `metadata.probability` times 100. `1.0` is won and `0.0` is lost, as the pipelines guide says; a stage whose
    `metadata.isClosed` is `false` is open. The default pipeline is the one with the id `default`, else the first.
  - task, call, meeting, note, email: the five engagement objects, one to one. Links to records are associations created
    with the record (the documented default association type ids per pair). A create sets the time of the activity
    (`hs_timestamp`) to the handle's clock, except for a task, where it is the due time, a call, where it is the call's
    `at`, a meeting, where it is the start, and an email, where it is the email's `at`, and returns the links it sent
    without reading them back. Links are read with one batch association read per linked object, all pages, in paths
    that use object type ids (`0-1` contacts, `0-2` companies, `0-3` deals, `0-136` leads). Leads exist only on some
    plans, so `narrow` asks for one lead: when HubSpot refuses, `maxLinks.lead` is 0 on notes, tasks, calls and
    meetings. A read of the links to leads that is refused for a missing permission counts as no links. `narrow` also asks for one email: a key without
    `sales-email-read` gets 403, and the connection then has no emails. No engagement
    has a search field, so none has `search`.
  - note: `hs_note_body` is `body`; `subject` and `bodyHtml` are not declared, because whether the body comes back as
    HTML is unsettled. Links to contacts, companies, deals and leads (type ids 202, 190, 214, 855).
  - task: `tasks` (`0-27`). `hs_task_subject` is `subject`, `hs_task_body` is `body`, `hubspot_owner_id` is
    `ownerId`. `hs_timestamp` is `due`, always an `instant`: HubSpot keeps a moment, so `dueKinds` is `instant`
    and core refuses a `date` due, and `due` is required on create because `hs_timestamp` is. `subject` is not clearable: HubSpot refuses a
    task without one. `hs_task_status` is
    `taskStatus`, its options read from the property; `done` is true when the status is `COMPLETED`. A write that
    names `taskStatus` sends it, and is `validation_failed` when `done` disagrees with it; one that names only `done`
    sends `COMPLETED` or `NOT_STARTED`. `hs_task_priority` `LOW`, `MEDIUM`, `HIGH` are `low`, `normal`, `high`; any
    other value is left out. `hs_task_type` and the other task properties are custom fields of the account.
    `completedAt` and `bodyHtml` are not declared: the docs name no completion time property, and whether the body
    is HTML is unsettled. Links to contacts, companies, deals and leads (type ids 204, 192, 216, 647).
  - call: `calls` (`0-48`). `hs_call_title` is `subject`, `hs_call_body` is `body`, `hubspot_owner_id` is `ownerId`,
    `hs_timestamp` is `at` (required on create, not clearable), `hs_call_direction` `INBOUND`, `OUTBOUND` is
    `direction`, `hs_call_duration` (milliseconds) is `durationSeconds`, rounded, and `hs_call_disposition` is
    `outcome`, the key of one of the account's outcomes, which the field definition lists. `phone` is the other
    party's number: `hs_call_to_number` on an outbound call, `hs_call_from_number` on an inbound one, and not read when
    the direction is unknown. The direction says which property to send, so an update with only one of `phone`
    and `direction` reads the call for the other. A create with `phone` and no `direction`, or an update of a call that
    has none, is `validation_failed`. `phone` is not clearable: HubSpot keeps both numbers. `direction` is not either:
    HubSpot takes the empty value and keeps the old one. `hs_call_status` and the other
    call properties are custom fields of the account. `bodyHtml` is not declared, as for tasks. Links to contacts,
    companies, deals and leads (type ids 194, 182, 206, 597).
  - meeting: `meetings` (`0-47`). It has no `listDeleted`: HubSpot answers 400, "Paging through deleted objects is
    not yet supported for object type 0-47" (settled 2026-12-23). `hs_meeting_title` is `subject`, `hs_meeting_body` is `body`, `hubspot_owner_id` is
    `ownerId`, `hs_meeting_location` is `location`. `hs_meeting_start_time` is `startAt`, and a write sends it as
    `hs_timestamp` too, because the docs ask for the two to match; a read with no start time uses `hs_timestamp`, then
    the creation time. `hs_meeting_end_time` is `endAt`; a read with no end time uses the start. `subject`, `ownerId`
    and `startAt` are required on create because the docs mark their properties required, and `endAt` because the
    unified model requires it; none of the four is clearable. HubSpot has no attendees and no all-day property, so
    `attendees` and `allDay` are listed unreadable and never writable: reads give an empty list and `false`, and core
    lets a write through only with those empty values. `hs_meeting_outcome` and the other meeting properties are custom
    fields of the account. `bodyHtml` is not declared, as for tasks. Links to contacts, companies, deals and leads (type
    ids 200, 188, 212, 601).
  - email: `emails` (`0-49`). `hs_email_subject` is `subject`, `hs_email_text` is `body`, `hs_email_html` is
    `bodyHtml`, `hubspot_owner_id` is `ownerId`, `hs_timestamp` is `at` (required on create, not clearable).
    `hs_email_direction` `EMAIL` is `outbound` and `INCOMING_EMAIL` is `inbound`; `FORWARDED_EMAIL` and any other value
    are not read. `direction` is not clearable: HubSpot refuses an email without one. `from`, `to` and `cc` are `create_only` and not clearable: the docs set them through the one
    `hs_email_headers` value (`from`, `to`, `cc`, `bcc`, each address an object with `email`), which a write sends whole
    when any of the three is given. `from` is read from `hs_email_from_email`. `to` and `cc` are unreadable: the docs do
    not say how `hs_email_to_email` lists several recipients, and no property holds the copied recipients. The field
    definitions name `hs_email_headers` as backing `from`, because core makes a field whose backing properties are all
    read-only unwritable, and `from` is also read from the read-only `hs_email_from_email`; `hs_email_to_email` backs
    no field and is a read-only custom field. `hs_email_status` and the other email properties are custom fields of
    the account. Links to contacts, companies and deals (type ids 198, 186, 210), not to leads: the
    vendor's list of association types has none from an email to a lead.
  - Requests ask for every property key of the object from the field cache, because the vendor returns only a default
    set otherwise.
- Sync: no modified-since list parameter. `list` with `modifiedSince` uses search filtered on the last-modified
  property (`GTE`, epoch milliseconds), sorted ascending, 200 per page. Search returns at most 10,000 results per query,
  so the connector's cursor keeps the query's start time and the vendor's paging position, and before a page would pass
  the 10,000 mark it starts a new query from the last record's time of change. Records changed at that instant come
  again; the host upserts by id. If every record of a query changed at the same millisecond, the query cannot move on
  and the vendor refuses the page past 10,000 (unsettled whether that can happen). Search lags behind
  writes, so `modifiedSince: best_effort`, with a README note that a host should overlap its windows by a few
  minutes. `list` without it uses the plain list endpoint, 100 per page.
- Deletes: `archived=true` lists, filtered by `archivedAt` at or after `since`. The vendor has no filter on that time
  and does not state the order, so `listDeleted` reads every archived record, 100 per page, and a page can be empty
  with a next one. A record without a readable `archivedAt` is kept, without `deletedAt`. How long archived records
  stay listed is unsettled, so `deletedWindowDays` is absent. `mergedInto` is unsettled.
- Search: vendor filters narrow the results, then the connector keeps only exact matches. The vendor's string filters
  ignore case, so its result can hold more than an exact match. Company `domain`: `IN` on the normalized domain with
  and without `www.`, then the normalized domains compared. Names: `EQ` on the trimmed name, then the trimmed names
  compared, case included. Contact email: `EQ` on the normalized address, then the normalized `email` property compared,
  so a contact found only through an additional email is left out. Phone search uses the vendor's searchable phone
  property, which drops the country code, then core's exact filter. 200 per page, the vendor's maximum.
  `searchConsistency: eventual` everywhere.
- Concurrency: `optimisticConcurrency: false`. Clearing a field sends an empty string.
- Custom fields: Properties API. The key is the property's internal name. Enum values are written by internal value;
  multi-select values are joined with semicolons. Numbers travel as strings, which map straight to `Decimal`.
  Types: `html` is `textarea`; an enumeration shown as `booleancheckbox` is `boolean`; a number with a currency hint is
  `money`, in the account's currency; a percentage is a `number`, because how it is stored is unsettled. `file`,
  `json`, `object_coordinates` and an enumeration whose options live outside the property (`externalOptions`) are
  `unsupported`. So is an enumeration without options: `hs_all_contact_vids` and `hs_all_attendee_emails` hold ids and
  addresses (settled 2026-12-23).
- Settled on 2026-12-23 against a test account: the answer to an update holds only the properties that changed, so every
  update reads the record afterwards. A record without links comes back in the `errors` of a `207` association read.
  `hs_email_headers` is accepted without names.
- Limits: the manifest carries the limits of a marketplace app, `rate` 110 per 10 seconds per tenant, and `rate` 5 per
  second per tenant for the `<object>.search` operations only. A private app has lower limits by plan (100 per 10
  seconds on Free and Starter, and a daily quota of 250,000); the README tells its operator to set `limitsOverride`.
  There is no connector option for this.
  - Quota readings from the remaining-requests headers; search responses carry none.
- Errors: `{ status, message, category, errors[] }`. `429` with `policyName` `DAILY` is `quota_exhausted`, otherwise
  `rate_limited`. `423 Locked` retries after 2 seconds. `477` (account moving data centers) is `unavailable` with its
  `Retry-After`. `403` with missing scopes is `permission_denied`.
- Unsettled: refresh token lifetime and rotation; PKCE; the properties that hold a deal's currency, lost reason and
  probability; which pipeline is the default one when none has the id `default`; whether a deal can be without a stage;

  how long archived records are listed; how merged ids are reported for `mergedInto`; the error for a duplicate email on
  create; the search delay in practice; the URL length limit when every
  property is requested (fall back to batch read if it is too short); the private app tier limits by plan; whether `IN`
  on `domain` matches regardless of case, as the docs say string filters do; the format of `hs_additional_emails`; which
  contact property holds a birthday, if any; whether the owners `email` filter ignores case; the largest `limit` the
  owners list accepts; whether the batch association read gives `toObjectId` as text or as a number (the reference and
  the guide differ; both are accepted); whether a note, task, call or meeting body comes back as HTML; how `hs_email_to_email` lists several recipients; which property, if any, holds the time a task was
  completed; whether an account without leads refuses the list of leads and an activity's links to leads, and with which
  status; the type id of an email's association to a lead; which owner fields hold a queue's name; which
  lead property holds the lead owner (the docs name only "Lead Owner"); how a converted lead can be told apart; whether the companies scopes are enough for every lead endpoint in practice.

- Changes: proof `app`, with version 3 of the request signature and `clientSecret`; without it the connector reports no
  changes. The operator subscribes once in the app's webhook settings, so `watch` sends nothing. Both the classic events
  (`contact.creation`) and the `object.*` events are read. An `associationChange` is an update of the record it is from.
  A merge gives one `merged` for each record that is gone and an update of the one that is left. Users are left out: the
  event names a user record, not the owner that a unified user is.
- Unsettled for changes: whether the type of an event is in `subscriptionType` or `eventType` (the guide's table and its
  sample differ; both are read); whether `objectTypeId` can hold a name; whether an app whose sign-in is a service key can
  receive events; how long events take.

## 3. Pipedrive (`pipedrive`)

- Notes: `vendors/pipedrive.md`.
- API: version 2 (`/api/v2/...`) for deals, persons, organizations, activities, pipelines, stages, the field
  endpoints, search and lead conversion. Version 1 (`/api/v1/...`) only where version 2 has no endpoint: leads, notes,
  users, activity types. The vendor ended support for the version 1 endpoints that version 2 replaces on 2026-08-01,
  so the connector never calls those.
- Auth: two grant kinds.
  - `authorization_code`: authorize at `oauth.pipedrive.com`, tokens at `oauth.pipedrive.com/oauth/token` with
    the client id and secret as HTTP basic auth and a form body. Access tokens last 60 minutes. The refresh token
    keeps its value and expires after 60 days without use, so `refreshTokenRotation: 'none'`; a grant unused for 60
    days needs the install flow again (`auth_required`). `pkce: false` (not documented). No revoke
    endpoint is documented: `revoke` is not declared.
  - `api_key`: a user's personal API token in the `x-api-token` header. One per user; making a new one breaks the
    old. `verifyApiKey` calls the current-user endpoint.
- Tenancy: `one_per_grant`, one company account per grant. `tenant.tenantId` is the numeric company id from the
  current-user endpoint. The token response's `api_domain` (the company's own host) is stored in
  `credentials.attributes.apiDomain` and is `apiBase`. For an API key `apiBase` is `https://api.pipedrive.com`.
  `TenantSettings` come from the current user (`default_currency`, `timezone_name`); company-level values are
  unsettled.
- allowedHosts: `oauth.pipedrive.com`, `api.pipedrive.com`, `*.pipedrive.com`.
- Objects:
  - user: `users` (v1), read only.
  - company: `organizations`. contact: `persons`; `companyId` from `org_id` (one organization per person).
    `title`, `birthday` and `addresses` (`job_title`, `birthday`, `postal_address`) are read only: the vendor takes them
    only with contact sync. A create sends both name parts, `''` for the one not given; an update sends only the parts
    given. Email and phone labels: only `work` and `home` are documented, so other kinds are written without a label
    and other labels read as `other`.
  - lead: `leads` (v1, UUID ids). A vendor lead holds a title and links to a person and an organization, not its own
    name and contact details. Read: `name` from the title; `emails`, `phones` and names from the linked person;
    `companyName` from the linked organization (fetched in one batch per page with the `ids` filter); a title that is
    empty falls back to the person's name, then to the lead id. `title` from the person's `job_title`. `ownerId` from
    `owner_id`. `converted` and `convertedDealId` from the lead's `deal_id`, `convertedContactId` and
    `convertedCompanyId` from its links once converted. `website`, `source`, `leadStatus` and `convertedAt` are not
    read. Lists are offset pages, as for notes, of at most 100, with `converted=true` so converted leads are listed too;
    `includeArchived` lists `leads/archived` after them through a cursor that starts with `archived:`, as for deals.
    An id that is not a UUID is `not_found` before any call. Create: the connector creates the organization when
    `companyName` is set, then the person, then the lead, titled with the person's name; if a later call fails, the
    error carries `partial` with the ids already created, as for `convert`. Update: the organization step (rename the
    linked one, or make and link a new one), the person step (`PATCH` the linked person, or make and link a new one),
    then a `PATCH` of the lead's own fields; the title is not changed. A delete is `permanent`. Custom fields are the
    custom deal fields, as top-level keys of the lead (money as the key plus `<key>_currency`).
  - lead convert: declared, with `convertRequires: ['deal']`; the scope is `leads:full`. The vendor makes the deal
    from the lead as it stands, so the connector first sets the lead (one PATCH, only the keys that differ) to what
    the deal should have: `title` from `deal.name`, `person_id` and `organization_id` from `contact` and `company`,
    `owner_id` from `ownerId`, `expected_close_date` from `deal.closeDate`. `create` takes the lead's own person or
    organization; a lead without one is `validation_failed`, because there is nothing to make one from. Company
    `none` unlinks the organization. It then starts the job (`POST /api/v2/leads/{id}/convert/deal` with `stage_id`,
    or `pipeline_id` when no stage is given; a `won:` or `lost:` stage is `validation_failed`) and polls its status
    with core's `pollJob` until `completed`, `failed` or `rejected` (`timeout` after 2 minutes). `failed` and
    `rejected` are `rejected`, as is a lead that was converted already. If the conversion fails after the PATCH, the
    lead keeps the changes; no record was made.
  - deal: `deals`. `amount` from `value` and `currency`. `contactIds` is `[person_id]`; deal participants are not
    read in version 1. `outcome` from the deal `status` (`open`, `won`, `lost`). `closeDate` is
    `expected_close_date` while open and the local close date once closed; it is written to `expected_close_date`.
    `lostReason` exists only on a lost deal: the vendor refuses it on another one and drops it when the deal is
    reopened. A write of it with another stage, or on a create without a lost stage, is `validation_failed`; clearing it
    on a deal that is not lost changes nothing. `probability` can be written only when a pipeline has deal probability
    turned on (`narrow` reads the pipelines).
    Archived deals come from `deals/archived`; with `includeArchived` they follow the others through a cursor that
    starts with `archived:`.
  - pipeline: `pipelines` with their `stages`, `probability` from `deal_probability` when the pipeline has deal
    probability turned on. Won and lost are deal statuses, not stages, so each pipeline lists two more stages after
    its own, named `Won` and `Lost`: `won:<pipelineId>` and `lost:<pipelineId>`, outcomes `won` and `lost`. An update
    to one of them sets the deal status and keeps the deal's real stage; a read always reports the real stage, with
    `outcome` from the status. The default pipeline is the live one with the lowest `order_nr`, so every pipeline is
    read at once: one call for all pipelines and one for all stages, 500 each at most; an account with more is
    `unsupported`. A get reads the same two lists. A deleted pipeline is archived, and so are its stages.
  - task, call, meeting: `activities`, split by the activity type key: `call` is call, `meeting` is meeting, every
    other type (task, deadline, email, lunch, custom types) is task. The vendor has no filter by type, so each list
    reads every activity and keeps those of its own kind; a page may come back short. A get or write of an id of
    another kind, or of a deleted activity, is `not_found`, so an update or delete reads the activity first. A create
    sends the type key `task`, `call` or `meeting`. `note` is `body`; `participants` (else `person_id`), `org_id`,
    `deal_id` and `lead_id` are `links`, at most one company, deal and lead. `due_date` and `due_time` are read as UTC
    and written in whole minutes: task, call and meeting declare `timePrecision: 'minute'`, so core refuses another
    moment; the connector refuses a `duration` that is not whole minutes or is
    longer than 9999:59, as `validation_failed`. Task: `due`
    is an instant with a time, a date without; `completedAt` from `marked_as_done_time`. Call: `at` from the due date
    and time, `durationSeconds` from `duration`. Meeting: `endAt` is the start plus `duration`; with no due time the
    meeting is all day and lasts one day, so a longer all-day meeting is `validation_failed`. A change to only one of
    `startAt`, `endAt` and `allDay` keeps the others from the current activity. `location` is the address `value`.
    Attendees are read with `include_fields=attendees`: `person_id` is a contact, `user_id` a user; `accepted`,
    `declined` and `tentative` are themselves, `noreply` and `needsAction` are `none`, and `none` is written as
    `noreply`. Custom fields from `activityFields`.
  - note: `notes` (version 1 only), offset pages: the cursor is `next_start`, sorted by `id` (or by `update_time` with
    `updated_since` in whole seconds, so `modifiedSince` is `best_effort`: a note changed during the scan moves to the
    end and can push another past the offset). Inactive notes (`active_flag` false) are left out of lists and a get of
    one is `not_found`. `content` is `bodyHtml`, `user_id` is `ownerId`; there is no subject and no plain body.
    `person_id`, `org_id`, `deal_id` and `lead_id` are `links`, at most one of each, written only on create because
    clearing one with `null` is undocumented. An update is a `PUT` of the given fields, without a read first. No custom
    fields; `fields.list` is empty. A delete is `permanent`.
  - email: not declared (the mailbox API is unsettled).
- Sync: version 2 lists take `updated_since`, sorted by update time ascending, cursor pages of up to 500
  (`modifiedSince: reliable`; the filter has whole seconds, so the cursor carries the last timestamp and id).
  Leads (v1) filter on their update time too (`updated_since`, sorted by `update_time`), but in offset pages, so
  `modifiedSince` is `best_effort` as for notes. Notes have no documented filter: `modifiedSince: none`.
- Deletes: deleted records are kept 30 days. Only deals can be listed deleted (`status=deleted`), so only deal
  declares `listDeleted`; the others learn of deletes from webhooks (M11). `mergedInto` is not available from lists
  (webhooks carry it). The docs do not say whether a delete changes `update_time`, so every deleted deal is listed,
  without `deletedAt`, from `deals` and then `deals/archived`.
- Search: the vendor search endpoints with `exact_match`: persons by email, phone and name; organizations by name; leads
  and deals by title, the unified `name`; users by email with `GET /users/find` (version 1), active ones only. Name matches keep only exact ones, case included. Phone matches are then filtered by
  core's normalizer. A lead hit carries only the id and title, and leads have no list by ids, so each hit is read with
  its own call; a lead search page holds at most 20 hits, and a hit whose lead is gone is left out. Company domain
  search is not declared (the website field is not searchable). Search is index-served: `searchConsistency: eventual`.
- Concurrency: `optimisticConcurrency: false`.
- Clearing (seen on 2026-12-24): `null` empties custom fields, links, `probability`, `note`, `duration` and `location`.
  It is refused for `expected_close_date`, `lost_reason` and `website`, which `''` empties, for `industry`, which `0`
  empties (no option has the id 0), and for `address`, which `{}` empties. The owner, `value` and `employee_count`
  cannot be emptied, and an activity without a subject is named after its type, so these are not clearable.
- Hosts: an API token uses `https://api.pipedrive.com`, where version 1 is under `/v1`: leads are not found under
  `/api/v1` there. An OAuth grant uses the company's host, where both versions are under `/api`.
- Deleted records: a get of a company, contact or deal still returns it for 30 days, with `is_deleted: true`; the
  connector answers `not_found`. A write to one is a `400` whose text says it is deleted, also `not_found`.
- Custom fields: the version 2 field endpoints, read in pages of 500 (`limit`, `cursor`). The key is the vendor's
  40-character field hash; leads use the deal fields. Values are in the record's `custom_fields` object. Type mapping:
  `varchar`, `varchar_auto` text; `text` textarea; `double` number; `monetary` money; `enum` enum and `set` multi_enum,
  with option ids as keys; `date` date; `phone` phone; `user` user; `org` reference to company; `people` reference to
  contact; `time`, `timerange`, `daterange`, `address` unknown.
- Limits: the daily budget is counted in cost units per call, which the limiter does not count, so there is no
  `daily_quota` rule; the budget shows up as `quota_exhausted` errors. Burst rules per grant, the lowest plan's values
  by default (hosts on higher plans override): 80 requests for OAuth, 20 for an API key, and always 10 for the
  `<object>.search` operations. The docs count them over 2 seconds; a sandbox refused 20 every 2 seconds and took 20
  every 2.5, so the rules use 2.5 seconds. The API key rule is 18, because a sign-in with the key makes requests that
  core does not count. A burst `429` has `retry-after: 2`. Quota readings from the rate limit headers.
- Errors: `{ success: false, error, error_info }`. `402` (account not paid) and `415` (feature not enabled) are
  `plan_restricted`. `410` is `not_found`. `429` is `rate_limited`, or `quota_exhausted` when the window header still
  shows requests left. A `403` with an HTML body after repeated `429`s is `rate_limited`. A `403` for an entity limit
  is `rejected`.
- Unsettled: how a daily budget `429` differs from a burst `429`; PKCE; the fields of the current-user
  endpoint (company id, currency, time zone); duplicate detection and its error; the error for a write to a
  contact-sync-only person field; whether `pipelines` and `stages` list deleted ones;
  listing deleted persons, organizations and activities; the mailbox API for
  email; deal participants; the field codes in `activityFields`; whether an activity `note` is HTML; attendee status
  values besides `accepted` and `noreply`, and which ones a write takes; that `due_time` is UTC in version 2 (stated
  for version 1 only); that the type keys `task`, `call` and `meeting` exist in every account; the most notes per page;
  whether a note link can be cleared with `null`; whether a deleted note can be recovered; what `noteFields` returns,
  and whether a note can have custom fields; the shape of lead custom field values in version 1 (top-level keys, money
  with `<key>_currency`, inferred from the deal fields); the most leads per page; whether a deleted lead can be
  recovered; whether a lead's `update_time` changes when it is converted; whether a lead's title should follow a name
  change; whether a converted deal takes the lead's title, owner, person and organization (the docs state it only for
  `expected_close_date`); how long a conversion takes.

- Changes: proof `watch`, with version 2 webhooks and basic auth, whose password is the secret of the watch. One webhook
  for each entity: tasks, calls and meetings share `activity`, and pipelines need `pipeline` and `stage`. A stage that
  changes is an update of its pipeline. An activity whose type becomes another kind is `deleted` as the old kind and
  `created` as the new one. A delete with `merged_to_id` is `merged`.
- Unsettled for changes: whether the address keeps its query, which holds the id of the watch; the scope that
  managing webhooks needs (the API definition names `admin`); whether a delete of a merged record always carries
  `merged_to_id`; what a restore sends; whether converting a lead sends a delete; the format of `meta.timestamp` (the
  guide says 10 characters, its samples hold RFC 3339; anything else gives no `at`).

## 4. Zoho CRM (`zoho-crm`)

- Notes: `vendors/zoho-crm.md`.
- API: REST API version 8, pinned in one constant. `apiBase` is `<api_domain>/crm/v8`.
- Auth: `authorization_code` only, as a server-based client, with `access_type=offline` so a refresh token comes
  back. Zoho has no static API key; a self-client refresh token made by the host for its own account is stored as an
  ordinary OAuth grant. Data centers: the redirect carries `accounts-server`, and `exchange` sends the code to that
  accounts server (any other host fails with `invalid_client`). The token response's `api_domain` is kept in
  `credentials.attributes.apiDomain` and the accounts server in `credentials.attributes.accountsServer`, which
  `refresh` and `revoke` use. The client secret can differ per data center, so the option `clientSecret` is one secret, or
  one per data center. Access tokens last 60 minutes. Refresh tokens do not expire, but a user keeps at most
  20 and the 21st invalidates the oldest (a README note says so). The vendor allows 10 refreshes per 10 minutes per
  refresh token, which core's refresh coordination keeps far below. `pkce: false` (not documented).
  `refreshTokenRotation: 'unknown'`. Revoke endpoint exists.
- Tenancy: `one_per_grant`: tokens belong to one organization in one environment (production, sandbox, developer;
  the consent screen asks which organization). `tenant.tenantId` is the organization id from the organization
  endpoint (unsettled). `TenantSettings` from the same endpoint.
- allowedHosts: one table in one constant, per data center: the accounts server (`accounts.zoho.com`,
  `accounts.zoho.eu`, `accounts.zoho.in`, `accounts.zoho.com.au`, `accounts.zoho.jp`, `accounts.zoho.com.cn`,
  `accounts.zoho.sa`, `accounts.zohocloud.ca`) and its API hosts (`www.`, `sandbox.` and `developer.` in front of the
  data center's `zohoapis` domain). An `accounts-server` or `api_domain` outside the table fails the grant with
  `response_invalid`. The API domains of the data centers the docs do not show are unsettled.
- Objects:
  - user: `users`, read only; every user, the inactive ones included, with the type `AllUsers`.
  - company: `Accounts`. contact: `Contacts`; `companyId` from the `Account_Name` lookup.
  - lead: `Leads`. `converted` from `Converted__s`; ids of the converted records from the convert fields.
  - lead convert: declared, one call. `existing` contact and company map to the vendor's `Contacts` and `Accounts`
    ids; `create` lets the vendor create them. `company: none` is `unsupported` (unsettled whether the vendor allows
    it). The vendor needs a close date on the deal, so a `deal` without `closeDate` is `validation_failed`.
  - deal: `Deals`. `contactIds` is `[Contact_Name]`; the contact roles list is not read in version 1. `outcome` from
    the stage's forecast type (`Open`, `Closed Won`, `Closed Lost`).
  - pipeline: the pipelines API, read for each deal layout. A tenant without pipelines gets one pipeline from the
    `Stage` picklist. A deal holds its pipeline and stage by name, so the stored names are the ids. The values of the
    `Stage` field carry the forecast type and the probability of each stage (from the vendor's SDK), so a read of deals
    reads that field too.
  - task: `Tasks`; `done` is the status `Completed`. call: `Calls`; the length is read from the field in seconds and
    written as hours and minutes. meeting: `Events`; a query does not give the participants, so a list reads them with a
    second request, and a write sends no invitations. email: not declared.
  - Links: `Who_Id` is a contact and `What_Id` any other record, with its module in `$se_module`. A list asks for the id
    of the record in `What_Id` per module (`'What_Id->Accounts.id'`), because a query does not name the module.
  - note: `Notes`, with its own endpoints, not queries: `GET /Notes` by page, for administrators only, without
    `modifiedSince` and without a list of deleted notes.
- Sync: `list` uses the query language (COQL), because the plain list endpoint returns at most 50 fields per call:
  `Modified_Time` at or after `modifiedSince`, ordered by `Modified_Time` and `id`, 2,000 rows per call. A query can
  reach 100,000 rows, so the cursor keeps the last timestamp and id and starts a new query from there
  (`modifiedSince: reliable`). `get` uses the record endpoint.
- Deletes: the deleted-records endpoint with `If-Modified-Since`; entries stay 60 days (recycle bin) or 120 days
  (permanent). `mergedInto` is unsettled.
- Search: names (companies and deals), `Email` and `Website` with COQL, which sees a record as soon as it is written.
  The vendor has no search of users, so a search page of users is one page of the user list with only the exact email
  addresses kept. Phone numbers with the
  search endpoint's `phone` parameter, which finds a number in any phone field however it is written, but misses
  records written a moment ago and needs the vendor's search scope as well. The exact value is always checked again.
  `searchConsistency: eventual`, for the phone search.
- Concurrency: the vendor takes `If-Unmodified-Since` on update, but the error on a mismatch is not documented, so
  `optimisticConcurrency: false` until a sandbox call proves it. Clearing a field sends `null`.
- Writes: at most 100 records per call; a `207` means some records failed, each with its own code.
- Custom fields: the field metadata endpoint. The key is the field's API name. Type mapping: `text` text;
  `integer`, `bigint`, `decimal` number; `percent` percent; `currency` money; `boolean`; `date`; `datetime`;
  `picklist` enum and `multiselectpicklist` multi_enum, with the actual value as the option key; `email`; `phone`;
  `website` url; `lookup` reference; `ownerlookup` and `userlookup` user; every other type unknown.
- Money: the organization's home currency unless the tenant has more than one currency (unsettled).
- Limits: the daily budget is in credits per call over a rolling 24 hours, which the limiter does not count, so there
  is no `daily_quota` rule; quota readings from the remaining-credits header, which the vendor sends only past half
  the budget. `concurrency` per tenant 5 by default (the Free edition; hosts on paid editions override with 10 to
  25), and `concurrency` 10 for every `<object>.list` operation and `lead.convert`, which the vendor counts
  separately.
- Errors: `{ code, details, message, status }`, per record. `INVALID_DATA`, `MANDATORY_NOT_FOUND`,
  `REQUIRED_PARAM_MISSING` are `validation_failed`. `DUPLICATE_DATA` is `duplicate`. `ID_ALREADY_CONVERTED` is
  `conflict`. `RECORD_LOCKED` and `NOT_APPROVED` are `rejected`. `NO_PERMISSION` and `OAUTH_SCOPE_MISMATCH`
  are `permission_denied`. `429` is `rate_limited`, or `quota_exhausted` when it is the daily budget.
- Unsettled: the organization endpoint and its fields; the API domains of the CA, SA, JP, IN and AU data centers;
  refresh request parameters and rotation; PKCE; Retry-After; how a daily-budget `429` differs from a concurrency
  `429`; COQL's rules (required WHERE clause, field types it cannot select, date format); the `If-Unmodified-Since`
  error; the unit of `Call_Duration` (the API pages say hours and minutes, the help pages minutes and seconds); the
  times of an all-day event; a query over three modules of `What_Id`; a deal in a layout that is not the default one;
  converting without a company; merged records; search page size.

- Changes: proof `watch`, with one notification channel for all the modules of a watch and the secret as its token, which
  comes back in the body. A channel lasts a week at most, and one hour when more is asked, so it is opened for a week less
  five minutes, and `endsAt` is the earliest expiry in the answer. Notes and pipelines have no notifications. A
  notification names no account, and gives the time it was sent and not the time of the change, so there is no `at`.
- Unsettled for changes: whether the address keeps its query, which holds the id of the watch; the names of the operations
  (the sample shows `insert`; an unknown one is read as an update); how a restored or merged record is reported; whether
  `users.all`, which only an example names, works; the answer to closing a channel that has expired.

## 5. Dynamics 365 Sales (`dynamics-365`)

- Notes: `vendors/dynamics-365.md`.
- API: the Dataverse Web API (OData 4.0), version `v9.2` pinned in one constant. `apiBase` is
  `https://<org>.api.<region>.dynamics.com/api/data/v9.2`. Every request sends `Accept: application/json`,
  `OData-MaxVersion: 4.0` and `OData-Version: 4.0`.
- Auth: `authorization_code` through Microsoft Entra ID (v2.0 endpoints at `login.microsoftonline.com`, authority
  `organizations`), as a confidential client with a client secret. `pkce: true` (S256; Entra recommends it for every
  client). Scopes: `<environment URL>/user_impersonation`, `offline_access`, `openid`. Access tokens last 60 to 90
  minutes. Refresh tokens last 90 days and are replaced on every use (`refreshTokenRotation: 'every_refresh'`).
  There is no revoke endpoint, so `revoke` is absent. Client credentials (an application user) come later with that
  grant type (roadmap).
- Environment: one access token reaches one environment, and the scope must name it before sign-in. It is a setup
  input, `environmentUrl` (connector contract section 3). The connector accepts only
  `https://<org>.crm<N>.dynamics.com` (with `<N>` empty or a number) and derives the API host from it. Finding a user's
  environments through the Global Discovery Service comes later: the scope it needs and whether one refresh token
  serves several environments are unsettled.
- Tenancy: `one_per_grant`. `tenant.tenantId` is the organization id from `WhoAmI`. `credentials.attributes` holds
  `environmentUrl`, from which the API address is made.
- allowedHosts: `login.microsoftonline.com` and `*.dynamics.com`. Sovereign clouds (US government, China, the
  `microsoftdynamics.*` hosts) are not in version 1.
- Objects:
  - user: `systemusers`, read only. `isdisabled` sets `active`. Application users (`applicationid` set) are left out.
  - company: `accounts`. contact: `contacts`; `companyId` from `parentcustomerid` when it points to an account, and
    written with `parentcustomerid_account@odata.bind`.
  - lead: `leads`. `converted` is true when `statecode` is Qualified; the contact, company and deal ids come from
    `parentcontactid`, `parentaccountid` and `qualifyingopportunityid`. A disqualified lead is archived. The required
    `subject` of a new lead is its company name, else its own name, unless `customFields` gives it.
  - lead convert: declared, the `QualifyLead` action (`CreateAccount`, `CreateContact`, `CreateOpportunity` from
    `create` and `deal`). An `existing` contact or company is first set on the lead. The name, stage, close date and
    owner of the deal, and the owner of the new contact and company, are written after the action, with `partial` on
    failure.
  - deal: `opportunities`. `amount` is `estimatedvalue` in the record's currency; `closeDate` is
    `estimatedclosedate`; `companyId` is `parentaccountid`; `contactIds` is `[parentcontactid]`. `outcome` from
    `statecode` (Open, Won, Lost).
  - pipeline: each business process flow on opportunities, or on leads with stages for opportunities, is one pipeline;
    one that is not in use is archived. Its process stages are the stages, by `stagecategory` (the docs state no
    order). Each pipeline also gets the synthetic stages `won:<processId>` and `lost:<processId>`. The pipeline `default`
    (`open`, `won:default`, `lost:default`) holds the deals in no flow. The default pipeline is the active opportunity
    flow with the lowest `processorder`. Stages have no probability (`closeprobability` belongs to the deal).
  - deal stage: read from the table of each flow, whose row for the deal holds `activestageid`; a running row counts
    before a finished one, then the one changed last. This costs three requests for each page of deals and one more for
    each flow, so a page holds at most 200 deals. A move goes through `RetrieveActivePath` and one `PATCH` of that row
    for each stage. A won stage calls `WinOpportunity`, a lost stage `LoseOpportunity` with the default lost status
    (Canceled), each with an `opportunityclose` record. Won and lost opportunities are read only at the vendor: moving
    one is `unsupported` in version 1.
  - task: `tasks`. call: `phonecalls`. meeting: `appointments`. email: `emails`, `list` and `get` only. note:
    `annotations`, linked by `objectid`; attachment content is not read in version 1 (files come later).
  - activity links: one record, through `regardingobjectid_<table>_<activity>`. For calls and meetings, the contact
    parties also fill the contact links on reading.
  - task: `due` is an instant (`scheduledend`). A state cannot be set on create, so a task that starts done is created
    and then closed, with `partial` on failure. call: created open, since a completed one is read only; `at` is
    `scheduledstart`, else `actualstart`. meeting: attendees are written on create only, as records.
- Sync: `list` filters `modifiedon` at or after `modifiedSince`, ordered by `modifiedon` and the primary key, with
  `Prefer: odata.maxpagesize` (at most 5,000). Pages follow `@odata.nextLink` unchanged; the cursor holds it.
  `modifiedSince: reliable` (inferred: a plain filter on a system column; the docs give no sync recipe).
- Deletes: not declared in version 1. The vendor reports deletes only through change tracking, which works from a
  delta token, not from a time, and only on tables where an admin turned it on. A token-based delete feed is a
  contract change for later (roadmap). Merged accounts, contacts and leads are deactivated with `masterid` set, so
  they arrive through `list` as updates; `masterid` goes into `customFields`.
- Search: `$filter` equality on `emailaddress1`, `emailaddress2` and `emailaddress3`; on `telephone1`, `telephone2` and
  `mobilephone`; on `name` of companies and deals; on `internalemailaddress` of users; and `contains` on `websiteurl`, from which
  only companies of exactly the domain are kept. `searchConsistency: immediate` (inferred: the filter reads the record store).
- Concurrency: `optimisticConcurrency: true`. `version` is the record's `@odata.etag`; `expectedVersion` is sent as
  `If-Match`, and `412` with `ConcurrencyVersionMismatch` is `conflict`. Clearing a field sends `null`.
- Duplicates: the vendor suppresses duplicate detection on API writes by default. The connector keeps that default,
  so the vendor never returns `duplicate` unless a later option turns detection on.
- Custom fields: `EntityDefinitions(LogicalName=...)/Attributes`, custom ones where `IsCustomAttribute` is true. The
  key is the column's logical name (it carries the publisher prefix, for example `new_`). Type mapping: `String`
  text (email, phone or url when `FormatName` says so); `Memo` textarea; `Integer`, `BigInt`, `Decimal`,
  `Double` number; `Money` money; `Boolean` boolean; `DateTime` date when its behavior is date only, otherwise
  datetime; `Picklist` enum and `MultiSelectPicklist` multi_enum, with the option's integer value as the key;
  `Lookup` and `Customer` reference, or user when a lookup points only to users; `Owner` user; `Status` enum; every
  other type unsupported. A lookup with several tables, or a table outside the unified model, is read only. Lookups are written with the
  navigation property named in the relationship metadata.
- Money: every record carries `transactioncurrencyid`; a read expands its `isocurrencycode`. Writes with a currency set `transactioncurrencyid` from that
  table; an unknown code is `validation_failed`.
- Limits: the vendor counts per user and per web server, over a 5-minute sliding window: 6,000 requests, 20 minutes
  of execution time, and 52 at once. Defaults: `rate` 6,000 per 300 seconds per grant and `concurrency` 50 per grant
  (one grant is one user). Execution time is not counted; its `429` is handled like any other. The 24-hour
  entitlement (40,000 requests per licensed user) is not enforced by the vendor today, so there is no `daily_quota`
  rule; a note says so.
- Errors: `{ error: { code, message } }` with a hex code. `400` is `validation_failed`, `401` is `auth_required`
  after one refresh, `403` is `permission_denied`, `404` is `not_found`, `405` is `rejected`, `412` is
  `conflict` (or `duplicate` with `DuplicateRecord`), `413` is `validation_failed`, `429` is `rate_limited` with
  `Retry-After` in seconds, `503` is `unavailable`. A `500` with code `0x80040333` is `duplicate`.
- Unsettled: the Global Discovery Service scope; whether a test environment with the Sales tables is still free
  (unmanaged developer environments are suspended from 2026-12-15); the answer of `QualifyLead`; the converted contact
  and company ids on a qualified lead; the link names of activities and notes to leads and opportunities; the order of a
  flow's stages; the address of `RetrieveActivePath` and the order of its answer; the link column of the vendor's own
  flows; how attendees are written; the times of an all-day appointment; whether `lookuplogicalname` comes with a lookup
  to one table; which status a duplicate returns (412 or 500), and a change of a closed record.

- Changes: proof `watch`, with one service endpoint of the kind webhook for each watch and one asynchronous step for each
  table and message (`Create`, `Update`, `Delete`; a user has no delete). The secret of the watch is the webhook key,
  which comes back as `code` in the address. A step needs the id of its message and message filter, so `start` reads those
  first. Deleting the endpoint deletes its steps. Pipelines have no changes, and a merge arrives as an update.
- Unsettled for changes: whether the address keeps its own query next to `code`; which other columns a service endpoint
  and a step need; whether a filter on `primaryobjecttypecode` takes the logical name; which security role may register
  them (Microsoft's pages for the two tables do not say); whether moving a deal in its flow sends an update of the deal.

## 6. Freshsales (`freshsales`)

- Notes: `vendors/freshsales.md`. The vendor's reference is one page with inconsistent samples, so more items than
  usual are unsettled, and this connector is built last.
- API: REST, unversioned. `apiBase` is `https://<bundle alias>/crm/sales/api`.
- Auth: `api_key` only. The vendor documents no OAuth for apps outside its marketplace. Each user has one key, sent as
  `Authorization: Token token=<key>`. The setup inputs are the API key and `bundleAlias` (the host name shown under
  the key, for example `example.myfreshworks.com`); `verifyApiKey` checks it with one call to the owners selector.
  `pkce: false`, `refreshTokenRotation: 'none'`. No revoke. A `401` is `auth_required`, and the grant then needs a new
  key.
- Tenancy: `one_per_grant`. One key reaches the CRM account named by the bundle alias, and the vendor offers no
  account id endpoint, so `tenant.tenantId` is the bundle alias in lower case.
- allowedHosts: `*.myfreshworks.com` and `*.freshworks.com`. A bundle alias outside them is `validation_failed`.
- Objects:
  - user: the owners selector, `list` only (id and name; no email, so user search is not declared).
  - company: `sales_accounts`. contact: `contacts`; `companyId` is the entry of `sales_accounts` with `is_primary`. A
    write of it keeps the other links. Those are not read until many to many links exist (roadmap).
  - lead: not declared. The reference has no lead endpoint; leads are contacts with a lifecycle stage.
  - deal: `deals`. `amount` and `currency_id` (code from the currencies selector, cached per tenant); `closeDate` is
    `expected_close`; `companyId` is `sales_account_id`. `contactIds` is written as the difference against the current
    list (`contacts_added_list`, `contacts_removed_list`), so an update that changes it reads first. How contacts are
    read on a deal is unsettled: they are taken from `contact_ids`, from `contacts` in the deal, or from `contacts`
    beside a single deal.
  - pipeline: the deal pipelines selector and each pipeline's stages. Closed stages carry `choice_type` 4. Only the
    name tells a won stage from a lost one: the word Won or Lost. A closed stage with neither is `response_invalid`,
    never a guess. The default pipeline is the one whose stages `selector/deal_stages` gives. No stage probability.
  - task: `tasks`. The list endpoint needs one filter, so `list` runs the open and the completed filter in turn. A
    task's due is an instant. meeting: `appointments`, the same way; attendees are contacts or users and
    `create_only`, since an update adds to them; `ownerId` is `creater_id`, read only. Each links to one contact,
    company or deal. note: `notes`, `create`, `update` and `delete` only (the reference has no read). call: not
    declared (calls can be logged but not read). email: not declared.
- Sync: there is no list without a view and no modified-since filter. `list` uses the view whose name starts with All,
  or for deals the view Recent Deals, which the vendor names for it (unsettled). With `modifiedSince` it sorts by
  `updated_at` descending and stops at the first older record; without, by `created_at` ascending. Tasks and
  appointments have no order to ask for, so all of them are read and the older ones left out. A listed record that
  lacks fields the model needs is read on its own. Records updated while a sync pages can move between pages, so
  `modifiedSince: best_effort`. Page size is unsettled (default 25). An answer does not name its page, so the cursor
  holds the first record of the page before, and a page that starts with it again repeats the cursor.
- Deletes: `delete` is declared, `recoverable` for contacts, companies and deals (inferred: the hard delete is a call
  of its own) and `permanent` for the others. `list_deleted` is not declared: the vendor has no deleted-records list.
- Search: the lookup endpoint, exact match on one field: contacts by email and name, companies and deals by name.
  Phone and website search are not declared (the lookup does not take them). `searchConsistency: eventual` (a guess:
  the docs do not say).
- Concurrency: `optimisticConcurrency: false`. Clearing a field sends `null` (unsettled: the docs state it for reads).
- Custom fields: `settings/<entity>/fields`, custom ones read from and written to the `custom_field` object with `cf_`
  keys. The key is the field's `name`. Type mapping: `text` text; `textarea` and `paragraph` textarea; `number` and
  `decimal` number; `checkbox` boolean; `date` date; `date_time` datetime; `dropdown` and `radio` enum and
  `multi_select_dropdown` multi_enum, where the option key of a custom field is the text of the choice, since the
  samples store that, and the option key of a standard field is the choice id; `auto_complete` reference by its
  `lookup_type`, and user for `user`, read only when it names neither; every other type unknown. Several choices are
  joined with semicolons (unsettled). Standard fields that back no unified field are read only. The number of
  employees is a range, so it stays in `customFields`.
- Money: `amount` in the deal's currency; `base_currency_amount` goes into `customFields`.
- Limits: `rate` 400 per 60 seconds and 1,000 per 3,600 seconds per tenant (the Free and Growth plans; hosts on Pro
  and Enterprise override with 2,000 and 5,000 per hour). One vendor article says the limit is per account, another
  per user; the defaults assume per account, the stricter reading.
- Errors: `{ errors: { code, message } }`. `400` is `validation_failed`, `401` is `auth_required`, `403` is
  `permission_denied`, `404` is `not_found`, `429` is `rate_limited` (no `Retry-After` is documented, so core's
  backoff applies), `500` is `unavailable`. Accounts created before 2018-08-17 return `500` for validation errors; the
  connector cannot tell those apart, which a README note says.
- Unsettled: the default all-records view and page size; reading a deal's contacts; won versus lost stages; reading
  notes; how `null` clears a field; choice keys; whether limits count per account or per user; rate limit headers; how
  duplicates are reported; the older `freshsales.io` hosts; whether a free test account exists beyond the trial (14
  days; no free plan was listed in December 2026).

- Changes: proof `watch`, with `steps`: no API makes a workflow, so an administrator makes two for each object, one for new
  records and one for new or updated ones. The secret of the watch is in the header `X-Gimble-Secret`, and the content is
  one we define. Companies, contacts and deals only, because only their ids have a documented placeholder. Workflows have
  no trigger for a delete. An update counts only when it changes a field in the conditions of the workflow, so
  `modifiedSince` still finds the others.
- Unsettled for changes: whether the address keeps its query, which holds the id of the watch; whether the placeholder of
  an id gives digits only; whether "is changed" is offered for every type of field.

## Candidates for later

Notes: `vendors/prior-art.md` (one pass over vendor pages; many cells are not read). Ranked by fit with the unified
model and the version 1 contract. Each one gets its own research file, like the six above, before its section is
written.

1. Close: REST; API key and OAuth 2.0; leads, opportunities and custom fields over the API. Unknown: modified-since
   filter and rate numbers.
2. Copper: REST; API key and OAuth 2.0; leads with convert, opportunities, pipelines and custom fields; 180 requests
   per minute. Unknown: modified-since filter.
3. Attio: REST; API key and OAuth 2.0; 100 reads and 25 writes per second; webhooks. Its object model (lists and
   attributes) is the least like the unified model, so its mapping is the first thing to research.
4. Twenty: open source, REST and GraphQL; API key and OAuth; custom fields through its metadata API; can be self
   hosted for tests. Unknown: modified-since filter and leads.
5. Insightly: REST; API key only; leads, opportunities, custom fields; a daily quota per plan (`daily_quota` rule).
6. Bitrix24: REST; leads and deals; a leaky bucket limit per IP and account, which the version 1 LimitRule kinds do
   not express. Research the limit first.
7. Nutshell, Capsule, Keap, SugarCRM, monday CRM, folk: public APIs exist; too little was read to rank them.
8. Not candidates for now: Odoo (external API only on its custom plans, XML-RPC) and Less Annoying CRM (no public API
   page found).

Prior art, for positioning only. Hosted unified APIs (Merge, Unified.to, Apideck, Paragon, Membrane, hotglue) are
services, not libraries. The open-source servers (Nango, Revert) run as separate processes, and Revert has had no
release since 2024-05. The npm search found no maintained open-source library that unifies several CRMs in process,
which is the gap Gimble fills (inferred from one search pass, not proven).
