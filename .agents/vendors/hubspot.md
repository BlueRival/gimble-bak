# HubSpot CRM API: facts from official sources

Fact gathering only. Retrieved 2026-12-13.
Source abbreviations: D = https://developers.hubspot.com/docs/ ; R = https://developers.hubspot.com/docs/api-reference/latest/ ; GHS = https://github.com/HubSpot/HubSpot-public-api-spec-collection ; NODE = https://github.com/HubSpot/hubspot-api-nodejs . All D and R pages were read as their ".md" form (plain markdown). Quoted phrases are verbatim.

## 1. Product and API identity

- Product: HubSpot CRM (free CRM plus Sales, Marketing, Service, Content, Commerce, Data hubs; tiers Free, Starter, Professional, Enterprise). Source: D developer-tooling/platform/apis-by-tier, usage-guidelines.
- API style: REST, JSON. Auth by Bearer header. Also a GraphQL API exists for CMS data (not CRM write). Source: usage-guidelines (GraphQL limit mention).
- Versioning (date based, since 2026-03-30): R overview says "The 2026-09 APIs use a date-based versioning scheme (e.g., `/crm/2026-09/`)" and "All APIs, whether legacy, new, or beta, use the same root path as before: `https://api.hubapi.com/`". Example: `GET /crm/objects/2026-09/contacts`.
- New release every 6 months (March and September). Current = 6 months after GA; Supported after; "Unsupported: 18 months after a version originally went into GA". Beta versions are suffixed, e.g. `/2026-09-beta/`, and a `2027-03-beta` section exists. Legacy semantic versions (v1, v2, v3, v4) "are still supported and available at their previous URLs". Source: D developer-tooling/platform/versioning.md.
- Version pinning: the version is a path segment of every endpoint (`/crm/objects/2026-09/...`, `/crm/properties/2026-09/...`, `/oauth/2026-09/token`). A given integration pins by choosing the path. Legacy v3 CRM paths (`/crm/v3/objects/contacts`) still documented under "APIs / Legacy". Source: D _llms/apis.txt index, versioning.md.
- Base URLs: production `https://api.hubapi.com` (docs also show `https://api.hubspot.com` in the OAuth curl examples). Regional: `https://api-{hublet}.hubapi.com`, hublet in `na1, na2, na3, eu1, ap1`, documented only for the local webhooks journal (R webhooks-journal/journal-entries/guide.md). Normal CRM calls use the global host.
- Sandbox base URL: NOT STATED IN DOCS (checked D getting-started/account-types.md; it describes sandbox accounts but no separate API host). Standard sandbox accounts "If you have an Enterprise subscription". See section 2.
- Data format: JSON; property values in object responses are strings (spec: `properties` is `additionalProperties: type string`). Source: GHS PublicApiSpecs/CRM/Contacts/Rollouts/321895/2026-09/contacts.json.
- Object type ids: contacts `0-1`, companies `0-2`, deals `0-3`, tickets `0-5`, products `0-7`, line items `0-8`, quotes `0-14`, leads `0-136`, calls `0-48`, emails `0-49`, meetings `0-47`, notes `0-46`, tasks `0-27`, users `0-115`, communications `0-18`, postal mail `0-116`. Names may replace ids for contacts, companies, deals, tickets, notes in some endpoints. Source: R crm/understanding-the-crm.md.
- Generic object endpoints take `{objectTypeId}`: `POST /crm/objects/2026-09/0-1`; calls search example `/crm/objects/2026-09/0-48/search`. Source: understanding-the-crm.md.

## 2. Developer access

- Developer test accounts: "up to 10 test accounts"; "free HubSpot accounts with access to a 90-day trial of many enterprise features". They "expire after 90 days if no API calls are made"; renewal by API requires an OAuth token from an app in the same developer account, "no more than 30 days before" expiry. "Test accounts cannot sync data with other accounts." Source: D getting-started/account-types.md.
- Standard sandboxes: Enterprise subscription only, copies structure of the standard account. Source: account-types.md.
- Developer account fee: NOT STATED IN DOCS (checked account-types.md, getting-started/introduction.md).
- API access by edition: every tier has API access; limits differ by tier (section 5). A per-API tier table exists: D developer-tooling/platform/apis-by-tier.md (page body is a JS table; not read, NOT READ (tool)). Individual endpoints state tier in their spec (`x-hubspot-product-tier-requirements`, e.g. auth endpoints "FREE").
- Scope availability by tier (from D apps/developer-platform/build-apps/authentication/scopes.md): `crm.objects.leads.read/write` "Sales Hub Professional or Enterprise accounts only"; `crm.objects.custom.read/write` and `crm.schemas.custom.*` "Enterprise accounts only"; `crm.objects.*.sensitive.*` and `highly_sensitive.*` "Enterprise accounts only"; `crm.objects.contacts.read/write`, companies, deals, line_items, owners.read "Available to all accounts".
- Distribution models for an app (D apps/developer-platform/build-apps/authentication/overview.md):
  - `distribution: marketplace` "eligible for listing on the HubSpot Marketplace" (OAuth).
  - `distribution: private` with OAuth: "only want to install your app in a specific set of allowlisted accounts... you can install your app in a maximum of 10 accounts at a time."
  - Static auth (`auth.type: static`, `distribution: private`): single account.
- Marketplace review: "App listing submissions are manually reviewed by the HubSpot Ecosystem Quality team". Requirements include OAuth as sole authorization method, "at least three active, unique installs" (unaffiliated production accounts active in last 30 days), single public app ID, agree to Technology Partner Program Agreement, live Terms and Privacy URLs; initial review "within 10 business days", whole process "no more than 60 days". Source: D apps/developer-platform/list-apps/listing-your-app/app-marketplace-listing-requirements.md. Error rate rule: requests resulting in errors "shouldn't exceed 5% of your total daily requests" to be certified (usage-guidelines.md).
- Whether a marketplace listing is REQUIRED for use by other companies' customers: the docs read say OAuth is required for multiple accounts, and that "private" distribution caps at 10 accounts; they do not state that any customer count above 10 must be marketplace-listed in those words. Treat as inferred: more than 10 installs needs marketplace distribution. Pages: overview.md, usage-guidelines.md.
- Marketplace fees: NOT STATED IN DOCS (checked listing requirements page).
- Terms: HubSpot Acceptable Use Policy and API Terms (https://legal.hubspot.com/hs-developer-terms), referenced in usage-guidelines.md. Not read.
- Legacy apps: "legacy public apps" (max 100 per developer account) and "legacy private apps" (max 20 per HubSpot account), still documented; new apps are built on the developer platform (platform versions 2025.2, 2026.03 Supported, 2026.09 Current; 2025.1 sunset 2026-08-01). Source: usage-guidelines.md, versioning.md.

## 3. Authentication

Three credential kinds for CRM calls, all sent as `Authorization: Bearer <token>` (D .../authentication/overview.md):

1. OAuth access token (app installed by many accounts).
2. Static auth access token of an app with `distribution: private` and `auth.type: static` ("used for installing in a single account at a time", found in "app settings").
3. Service key (token looks like `pat-na1-...`), "configured with specific scopes", "managed or rotated". Legacy "private app access token" is the older equivalent (D apps/legacy-apps/private-apps/overview.md; page not read).
   Also: developer API key (`hapikey` query param, only for app-level features) and client credentials tokens (only for the webhooks journal).

OAuth 2.0 authorization code flow (D apps/developer-platform/build-apps/authentication/oauth/working-with-oauth.md; R authentication/manage-oauth-tokens.md):

- Authorize URL: `https://app.hubspot.com/oauth/authorize?client_id=...&scope=...&redirect_uri=...` (optional `optional_scope`, `state`). Account-pinned form: `https://app.hubspot.com/oauth/{accountId}/authorize?...`.
- Redirect: `?code=...`; error redirect `?error=error_code&error_description=...`. `redirect_uri` "must use https in production" (http allowed for localhost); "IP addresses are not supported".
- Token URL (2026-09): `POST https://api.hubspot.com/oauth/2026-09/token`, content-type `application/x-www-form-urlencoded`, all params in body (the older v1/v3 took query params). Legacy: `/oauth/v3/token`.
- Authorization-code exchange params: `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id`, `client_secret`.
- Refresh params: `grant_type=refresh_token`, `refresh_token`, `client_id`, `client_secret`.
- Token response fields (quoted example): `token_type: "bearer"`, `refresh_token`, `access_token`, `hub_id`, `scopes` (array), `expires_in: 1800`.
- Access token lifetime: "expires after 30 minutes" (`expires_in` 1800 seconds). Docs say "`Unauthorized (401)` requests are not a valid indicator that a new access token must be retrieved" (usage-guidelines.md): refresh by `expires_in`. No max token size.
- Refresh token lifetime and rotation: NOT STATED IN DOCS (checked manage-oauth-tokens.md, working-with-oauth.md, overview.md). Docs call it "your app's long-term authentication credential". The refresh response example in the page shows only the access token fields; whether a new refresh token is issued on refresh is NOT STATED IN DOCS.
- PKCE: NOT STATED IN DOCS (no mention of code_challenge in the three auth pages). Client secret is required in the token request.
- Other grants: `client_credentials` (`POST /oauth/2026-09/token`, `grant_type=client_credentials`, `scope=developer.webhooks_journal.*`), tokens "authenticate as your app rather than on behalf of a specific user", no refresh token, `expires_in` 1800. Implicit and password grants: NOT STATED IN DOCS.
- Revoke: `POST /oauth/2026-09/token/revoke`, form fields `client_id`, `client_secret`, `token`, `token_type_hint`; description "Deletes/Revokes provided Refresh Token". Source: R authentication/oauth-tokens/revoke-token.md (spec auth-oauth-v2026-09.json).
- Introspection: `POST /oauth/2026-09/token/introspect`, form fields `client_id`, `client_secret`, `token`, `token_type_hint` (`access_token` or `refresh_token`). Needs the app's client secret, so it works for OAuth tokens of your own app (not for private static tokens).
- Error body example: `{"error":"invalid_grant","error_description":"refresh token is invalid, expired or revoked","status":"BAD_REFRESH_TOKEN","message":"..."}`.
- Client secret rotation exists (overview.md "Client secret rotation").
- Per-region host in token response: the token response lists no host. The introspect response includes `signed_access_token.hublet` (example `"na1"`), and `hub_domain`. Refresh tokens and codes carry a region prefix (example `na1-aaaa-...`). Calls still go to `api.hubapi.com`; docs do not tell clients to switch host. Source: manage-oauth-tokens.md.
- Scopes (D .../authentication/scopes.md). CRM read/write scopes:
  - `crm.objects.contacts.read|write`, `crm.objects.companies.read|write`, `crm.objects.deals.read|write`, `crm.objects.leads.read|write`, `crm.objects.line_items.read|write`, `crm.objects.quotes.read|write`, `crm.objects.tickets.read|write`, `crm.objects.custom.read|write`, `crm.objects.owners.read`, `crm.objects.users.read|write`, `crm.objects.appointments|courses|orders|invoices|listings|services...`.
  - Schemas (properties/pipelines definitions): `crm.schemas.contacts.read|write`, `crm.schemas.companies.*`, `crm.schemas.deals.*`, `crm.schemas.line_items.read`, `crm.schemas.custom.*`; pipelines for orders `crm.pipelines.orders.read|write`.
  - Lists `crm.lists.read|write`; import/export `crm.import`, `crm.export`; `oauth` (required for token metadata); `sales-email-read` (emails for account-level or service-key access); `timeline` (Legacy).
  - Sensitive data: `crm.objects.<obj>.sensitive.read|write` and `.highly_sensitive.read|write`, "Enterprise accounts only".
  - Scopes for calls, meetings, notes, tasks: the scopes page lists no separate `crm.objects.notes.*`; the activity guides do not state a scope in the text I read (the "Required Scopes" accordions are stripped in markdown). Which scope covers notes/tasks/calls/meetings: NOT READ (tool).
  - Required, optional (`optional_scope`) and "conditionally required" scopes exist. "Access tokens reflect the scopes requested from the app and do not reflect the permissions or limitations of what a user can do": a contacts.read token "can view all contacts in the account and not only those owned by the authorizing user". User-level apps exist (`isUserLevel`, D .../authentication/user-level-apps.md; not read).
- Who can install: "Super Admin" or "HubSpot Marketplace Access" permission.

## 4. Tenancy

- One authorization maps to one HubSpot account (called account, hub or portal). Identifier: `hub_id` (integer) in the token response; also `portalId` in account details; webhooks carry `portalId`. Same number in all three.
- After OAuth: `hub_id` is in the initial token response. Also `POST /oauth/2026-09/token/introspect` returns `hub_id`, `hub_domain`, `user_id`, `user`, `app_id`, `client_id`, `scopes`, `expires_in`, `is_private_distribution`, `token_use`, and `signed_access_token.hublet`. Source: R manage-oauth-tokens.md, introspect spec.
- Account details endpoint: `GET /account-info/2026-09/details` returns `portalId`, `accountType` (e.g. `STANDARD`), `timeZone`, `companyCurrency`, `additionalCurrencies`, `utcOffset`, `utcOffsetMilliseconds`, `uiDomain`, `dataHostingLocation` (e.g. `na1`). Source: R account/account-information/guide.md and get-account-details.md. Scope required: NOT READ (tool; accordion stripped).
- Private/static token: no token-metadata endpoint with client secret; the `account-info/details` call returns the `portalId` for the token's account (inferred from the docs describing "the account associated with" the token; that phrase is in get-account-details.md).
- Can one token reach several accounts: No evidence. Each token is per account (introspect returns one `hub_id`). The authorize URL can be pinned to one account id. "Your app will not appear as a Connected App ... unless you generate the refresh token and initial access token."
- Data hosting: accounts live in data centers (na1, na2, na3, eu1, ap1). Error 477 "Migration in Progress" when an account is moving between data hosting locations; includes `Retry-After` (typically up to 24 hours). Source: D api-reference/error-handling.md.
- Install/uninstall events: webhooks journal event type ids `4-1909196` (install) and `4-1916193` (uninstall). Source: R webhooks-journal/guide.md.

## 5. Rate limits and concurrency

All from D developer-tooling/platform/usage-guidelines.md unless noted.

- Marketplace-distributed OAuth apps (legacy public apps, and platform apps on 2025.2 and 2026.03 with OAuth and marketplace distribution): "each HubSpot account that installs your app is limited to 110 requests every 10 seconds" (excludes CRM Search API per the page; remaining sentence of that page paragraph is cut in my read). API limit increase add-on does not raise it. NODE README says "Apps using OAuth are only subject to a limit of 100 requests every 10 seconds" (discrepancy with 110).
- Privately distributed apps (legacy private apps; platform apps with `distribution: private`): burst limit is per app, daily limit is shared per account:
  - Free and Starter: 100 per 10 seconds per app; 250,000 per day per account.
  - Professional: 190 per 10 seconds per app; 625,000 per day.
  - Enterprise: 190 per 10 seconds per app; 1,000,000 per day.
  - With API Limit Increase add-on: 250 per 10 seconds per app; "1,000,000 / account on top of your base subscription, for each limit increase"; max two increases.
- CRM Search API: "rate limited to five requests per second per account" (R crm/search-the-crm.md). Search responses carry no rate limit headers.
- Associations API: daily 500,000 (Professional, Enterprise), cap 1,000,000 with increase; burst 100 per 10 s (Free, Starter), 150 per 10 s (Pro, Enterprise), 200 per 10 s with increase. Batch read associations 1,000 inputs; batch create 2,000 inputs. Source: R crm/associations/associate-records/guide.md Limits.
- Imports: 80,000,000 rows per day; per file 1,048,576 rows or 512 MB; at most three imports processing at once (`DEFERRED`); over the limit gives 429. Source: R crm/imports/guide.md.
- Exports: 30 per rolling 24 hours, one at a time; association per row default 1,000. Source: R crm/exports/guide.md.
- Webhooks: HubSpot-to-you POSTs "will not count against your app's API rate limits"; concurrency limit 10 in-flight requests per installing account, up to 100 events per request (R webhooks/guide.md). Subscriptions per app: 1,000.
- Status code when exceeded: `429`. Body example: `{"status":"error","message":"You have reached your daily limit.","errorType":"RATE_LIMIT","correlationId":"...","policyName":"DAILY","requestId":"..."}`. `policyName` indicates daily or ten-secondly (`TEN_SECONDLY_ROLLING`). Daily limit resets at midnight in the account time zone setting.
- Headers (non-search): `X-HubSpot-RateLimit-Max`, `X-HubSpot-RateLimit-Remaining`, `X-HubSpot-RateLimit-Interval-Milliseconds`; `X-HubSpot-RateLimit-Daily` and `-Daily-Remaining` "not included in the response to API requests authorized using OAuth"; `X-HubSpot-RateLimit-Secondly` and `-Secondly-Remaining` deprecated and "no longer enforced". `Retry-After` header is documented for the webhooks journal 429s (R webhooks-journal/guide.md).
- Other codes: `423 Locked` ("Locks will last for 2 seconds", on high-volume syncs such as upserting thousands of companies), `502/504` and `503` retry after a few seconds, `524` after 100 seconds. Source: D api-reference/error-handling.md.
- Concurrency limit for REST calls (parallel requests): NOT STATED IN DOCS (only the 10-second windows above).
- Daily usage via API: "Retrieve private app daily API usage" `GET /account-info/2026-09/usage/...` (R account/account-information/get-usage-details.md; path not read).
- Batch size: batch endpoints for contacts limited to 100 records ("Batch operations are limited to 100 records at a time", R crm/objects/contacts/guide.md).
- Ratelimit helper: official Node client has a built-in limiter (bottleneck), defaults `minTime: 1000` style settings in README (NODE docs page D developer-tooling/sdks/node.md).

## 6. Pagination, filtering, search, incremental sync

- List endpoint: `GET /crm/objects/2026-09/{object}`; query `limit` (spec default 10; contacts guide: "You can retrieve up to 100 contacts in one request"), `after` (cursor), `properties`, `propertiesWithHistory`, `associations`, `archived` (default false). Response: `results[]` and `paging.next.after` plus `paging.next.link`. Source: GHS contacts.json 2026-09 and contacts guide.
- Search: `POST /crm/objects/2026-09/{object}/search` (R crm/search-the-crm.md). Body: `filterGroups[].filters[]` (`propertyName`, `operator`, `value` or `values`, `highValue`), `sorts`, `query`, `properties`, `limit`, `after`.
  - Filter operators: `LT, LTE, GT, GTE, EQ, NEQ, BETWEEN, IN, NOT_IN, HAS_PROPERTY, NOT_HAS_PROPERTY, CONTAINS_TOKEN, NOT_CONTAINS_TOKEN`.
  - Logic: filters inside a group are AND; groups are OR. "maximum of five `filterGroups` with up to six `filters` in each group, with a maximum of 18 filters in total" (VALIDATION_ERROR if more).
  - Only one sort rule. Page size default 10, maximum 200. `after` must be an integer.
  - Limits section quoted: "It may take a few moments for newly created or updated CRM objects to appear in search results."; "Archived CRM objects won't appear in any search results."; "five requests per second per account"; "A query can contain a maximum of 3,000 characters"; "limited to 10,000 total results for any given query. Attempting to page beyond 10,000 will result in a 400 error."
  - Eventual consistency: "a few moments" is the only statement; a numeric delay is NOT STATED IN DOCS.
  - Search through associations with pseudo property `associations.{objectType}`; "search through custom object associations is not currently supported".
  - Enumeration property filters are case-sensitive; string `IN`/`NOT_IN` values must be lowercase; phone searches use `hs_searchable_calculated_*` and exclude country code.
  - Search not supported for: `hs_body_preview_html` on calls, conversations, emails, meetings, notes, tasks; emails also `hs_email_html` and `hs_body_preview`.
  - Default returned properties: contacts `createdate, email, firstname, hs_object_id, lastmodifieddate, lastname`; companies `name, domain, createdate, hs_lastmodifieddate, hs_object_id`; deals `dealname, amount, closedate, pipeline, dealstage, createdate, hs_lastmodifieddate, hs_object_id`; engagements `hs_createdate, hs_lastmodifieddate, hs_object_id`.
- Changed-since: no dedicated "modified since" parameter on list endpoints in the pages read. The documented mechanism is Search with a filter on the last-modified property (`hs_lastmodifieddate`; for contacts the search table names `lastmodifieddate`) with `GT/GTE/BETWEEN` (the docs show a BETWEEN example on tasks last modified). The 10,000 result cap applies. "Last modified filter works as sync cursor" is inferred, not stated.
- Webhook journal gives changes for "the past 3 days" ("query for changes that occurred for your subscriptions over the past 3 days"), "optimized ... compared to the alternative of using the CRM search API" (R webhooks-journal/guide.md).
- Deleted records: DELETE moves records to the recycling bin ("You can later restore the contact within HubSpot"). `GET ...?archived=true` returns archived (deleted) records only ("Whether to return only results that have been archived"). Each object has `archived` (boolean) and `archivedAt`. There is no separate "deleted since" feed endpoint in pages read. Webhook events `*.deletion`, `*.restore`, `*.merge`, `*.privacyDeletion` exist. Archived records are excluded from search.
- Batch endpoints: `POST .../batch/read|create|update|upsert|archive` (contacts guide: batch limit 100). Batch read by `idProperty` (email, custom unique property). Batch read cannot return associations.
- Bulk: Imports API (CSV, `POST /crm/imports/...`), Exports API (`/crm/exports/...`), Object snapshots via webhooks journal ("Capture the current state of up to 200 CRM objects").
- Lists/segments: `crm.lists.*` scope; Lists API guide at R crm/lists/guide.md (not read).
- Query languages: no SQL-like language; only the filter JSON above. GraphQL only for CMS data.

## 7. Webhooks and change events

Two systems. Source: R webhooks/guide.md, R webhooks-journal/guide.md and sub-guides, D .../authentication/request-validation.md, D api-reference/error-handling.md.

- A. Classic webhooks (app level, "Any account that installs your app ... will be subscribed"): subscriptions at `/app-webhooks/2026-09/{appId}/subscriptions`; settings (`targetUrl`, `maxConcurrentRequests` "greater than five"). Cached up to five minutes. Up to 1,000 subscriptions per app.
  - CRM event types: `contact.creation`, `.deletion`, `.merge`, `.restore`, `.privacyDeletion`, `.propertyChange`, `.associationChange`; same set for `company.*`, `deal.*` (merge and restore listed), also ticket, line item, product, conversation. Scope required: `crm.objects.<object>.read`.
  - `associationChange` fires two events (both directions).
  - Payload (thin, array of events, up to 100 per request): `objectId`, `propertyName`, `propertyValue` (property changes only), `changeSource`, `eventId` ("not guaranteed to be unique"), `subscriptionId`, `portalId`, `appId`, `occurredAt` (ms), `subscriptionType`, `attemptNumber` (from 0). Merge events carry `primaryObjectId`, `mergedObjectIds`, `newObjectId`, `numberOfPropertiesMoved`.
  - Ordering: "HubSpot does not guarantee that you'll receive these notifications in the order they occurred. Use the `occurredAt` property" (legacy webhooks page R legacy/webhooks/guide.md).
  - Retries: on connection failure, timeout ("longer than five seconds ... to a batch"), or any 4xx or 5xx. "up to 10 times ... spread out over the next 24 hours".
- B. Webhooks journal (2026-09): polled event log. Client credentials token with scopes `developer.webhooks_journal.read`, `.subscriptions.read|write`, `.snapshots.read|write`, plus the CRM read scopes of subscribed objects. Subscriptions created via API only (not via app config). Global journal `https://api.hubapi.com/webhooks-journal/journal/2026-09/...` (`earliest`, `latest`, `offset/{offset}/next`, batch read of up to 100 offsets); local journal per hublet. Entries return a `url` to a file of JSON events; `propertyChanges` holds only changed properties on UPDATE (full set on CREATE); sensitive properties never included. Journal history: past 3 days. Journal-specific rate limits exist (section "rate limits" of journal guide; numbers not captured).
- Signature verification:
  - v3: header `X-HubSpot-Signature-v3`, HMAC SHA-256 with the app client secret over `requestMethod + requestUri + requestBody + timestamp`, base64 encoded; timestamp header `X-HubSpot-Request-Timestamp`; reject if older than 5 minutes (300000 ms). URI is `https://hostname + url` with listed URL-encoded characters decoded in the query string.
  - Older v1 and v2 signatures remain (`X-HubSpot-Signature`, check `X-HubSpot-Signature-Version`).
- Extension points that deliver to you also include workflow webhook actions (Marketing Enterprise, per usage-guidelines.md).

## 8. Errors

- Common shape (D api-reference/error-handling.md; spec GHS contacts.json `Error`): `{"status":"error","message":"...","correlationId":"<uuid>","category":"...","subCategory":..., "errors":[{"message":"...","code":"INVALID_INTEGER","context":{"propertyName":["discount"]},"in":"...","subCategory":"..."}],"context":{...},"links":{...}}`. Docs: "the fields ... should all be treated as optional in any error parsing". Required fields in the spec: `category`, `correlationId`, `message`.
- Codes in docs: `401` invalid auth; `403` missing scope (example: content-only token calling deals); `404` not found (record or merged id; see merge); `207 Multi-Status` for batch create when multi-status handling enabled by giving a unique `objectWriteTraceId` per input; `400` with `VALIDATION_ERROR` for search limit violations, for batch updates that target the same record twice, and for paging beyond 10,000; `414` URI too long or "Cannot have more than 250 identities on a profile" (merge); `423` Locked; `429`; `477` migration; `5xx`.
- 404 and 409 semantics for single not-found and duplicate: the docs read do not enumerate a `409` for duplicates. Duplicate-email create behavior (error code and status): NOT STATED IN DOCS (checked contacts guide, create-contact.md).
- Permission: `403` plus `context.missingScopes` example in the spec.
- Batch create may give partial success only with `objectWriteTraceId`. Batch line item create "silently merge[s]" identical inputs.

## 9. Data conventions

- IDs: `hs_object_id`, returned as `id` string, "should be treated as a string". Unique within an object type only. Source: R crm/understanding-the-crm.md.
- Unique identifiers: contacts `email` (plus `hs_additional_emails`, which are also unique identifiers), companies `domain`, any property with `hasUniqueValue: true` ("up to ten unique ID properties per object"). Use `idProperty` on get, update, batch read, batch upsert. Example: `GET /crm/objects/2026-09/contacts/{email}?idProperty=email`; `PATCH .../0-1/{contactEmail}?idProperty=email`.
- Upsert: `POST /crm/objects/2026-09/contacts/batch/upsert` with `idProperty` (email or custom unique property) and each input's `id`; response items carry `new` (boolean). "Partial upserts are not supported when using `email` as the `idProperty` for contacts". Upsert endpoints for companies, deals and other objects: NOT READ (tool/time; the companies and deals guides do not mention batch upsert).
- Dates: responses ISO 8601 UTC. Input accepts ISO 8601 or millisecond UNIX epoch. `date` properties: `YYYY-MM-DD`, epoch must be midnight UTC. `datetime`: `YYYY-MM-DDThh:mm:ss.sTZD`, always UTC `Z`. Displayed in the viewing user's zone. Source: R crm/properties/guide.md.
- Money and numbers: property type `number` ("numeric digits and at most one decimal"), values travel as strings. Currency of a deal: the account has `companyCurrency` and `additionalCurrencies` (account details). Deal currency property name and exchange-rate fields: NOT READ (tool; object definition tables are JS rendered). Products with tiered pricing: `hs_tier_prices` entries "must include a `currency` field" when multi-currency is on; `price` on line items "cannot be negative".
- Time zones: API values UTC; account time zone from account details; daily rate limit resets at midnight in account time zone.
- Optimistic concurrency (ETag, version, If-Match): NOT STATED IN DOCS (checked contacts, deals guides and the 2026-09 contacts spec, which lists no ETag parameter). Updates are `PATCH` partial writes; unset a value by sending an empty string ("To clear a property value, pass an empty string").
- Duplicate detection: automatic deduplication on contact email and company domain (knowledge base link in contacts and companies guides). Merge API: `POST /crm/objects/2026-09/{object}/merge` with `primaryObjectId` and `objectIdToMerge`. After merging, "If you read or update a record using the ID of a record that was merged into another, the request resolves to the record that remains". Beta "Primary ID Preservation for Merged Records" keeps the primary id; otherwise the id of the merged result may be new (`id` in merge response is "the record ID of the merged record").
- Property history: `propertiesWithHistory`.
- Checkbox property values: semicolon separated (`enumeration`).
- Pin an activity: `hs_pinned_engagement_id` on contacts, deals (one pinned per record).
- Record cloning does not copy unique property values.

## 10. Metadata and custom fields

- Properties API (R crm/properties/guide.md): `GET /crm/properties/2026-09/{objectType}` (all), `POST` (create), plus read, update, archive per property, and property groups. Contacts example: `/crm/properties/2026-09/0-1`. "To retrieve sensitive data properties, include the `dataSensitivity` query parameter with the value `sensitive`" (beta, Enterprise).
- Create requires `groupName`, `name`, `label`, `type`, `fieldType`.
- `type` values: `bool`, `enumeration`, `date`, `datetime`, `string` (limit 65,536 characters), `number`, `object_coordinates` and `json` (internal only). `fieldType` values: `booleancheckbox, calculation_equation, checkbox, date, file, html, number, phonenumber, radio, select, text, textarea`.
- Enumeration options: set by internal `value` (not label) on records ("you must use internal names to set values"); options are in the property definition (`options`). Details of the option object fields: NOT READ (tool; request tables stripped in markdown). Calculation properties by `calculationFormula`; "Calculation properties created via API cannot be edited within HubSpot".
- Display hints: `dateDisplayHint`, `numberDisplayHint`, `textDisplayHint`, `showCurrencySymbol`.
- Custom properties appear in records exactly as built-in ones, in `properties` by internal name, only when named in the `properties` query parameter (default responses return a small default set). Missing properties are `null` when requested and defined.
- Custom objects: Schemas API `crm/objects/2026-09/schemas` (guide R crm/objects/custom-objects/guide.md; scopes `crm.schemas.custom.*`, `crm.objects.custom.*`, Enterprise only). Record endpoints use the object type id (`2-xxxxx` style; exact id format not read). Associations of custom objects with search not supported.
- Association schema and limits endpoints: section 11h.
- Object definition pages (`.../contacts/object-definition`, `.../deals/object-definition`) list default properties but are rendered by JavaScript: NOT READ (tool). Headless Playwright was locked ("Browser is already in use"), tried twice.
- Limits Tracking API (R crm/limits-tracking/guide.md): reports usage against limits for records, associations, custom properties, pipelines, calculated properties, association labels, custom objects.
- Object Library, Pipelines Rules, Property Validations APIs exist (named in R crm index; not read).

## 11. Objects

Common record shape (spec `SimplePublicObject`): `id` (string), `properties` (map name to string), `createdAt`, `updatedAt` (ISO date-time), `archived` (bool), `archivedAt`, optional `associations` (map of object type to `results[{id,type}]`), `propertiesWithHistory`, `objectWriteTraceId`. Source: GHS contacts.json 2026-09.
Standard operations per CRM object (path prefix `/crm/objects/2026-09/{object}`): list `GET`, get `GET /{id}`, create `POST`, update `PATCH /{id}`, delete `DELETE /{id}` (to recycle bin), batch `POST /batch/{read|create|update|archive}`, search `POST /search`, merge `POST /merge` where documented.

### a. Users and owners (and teams)

- Owners (read-only): `GET /crm/owners/2026-09`, `GET /crm/owners/2026-09/{ownerId}`, `?archived=true` for deactivated users. Fields: `id` (owner id, used to assign records via `hubspot_owner_id`), `userId` (different, "will result in an error if it is used to assign ownership"; null when archived, then `userIdIncludingInactive`), email, names, `createdAt`, `updatedAt`, `archived`, `teams[{id,name,primary}]`. Scope `crm.objects.owners.read`. "The owners API endpoints are read-only." Source: R crm/owners/guide.md.
- Teams: appear only as `teams` inside owner records; a separate teams endpoint was not read.
- Users object `0-115`: `GET /crm/objects/2026-09/users`, `/{userId}`, `POST /batch/read`, `POST /search`; update allowed (scope `crm.objects.users.write`); properties include `hs_working_hours`, `hs_availability_status`, `hs_standard_time_zone`, `hs_job_title`, `hs_additional_phone`, calendar flags. "Users cannot be associated with other objects". User `id` here differs from user provisioning API id. Source: R crm/objects/users/guide.md.

### b. Companies

- Object `0-2`. Endpoints: `/crm/objects/2026-09/companies` (list, create), `/{id}`, `/batch/*`, `/search`, `POST /merge`. Create "at least one of ... `name` or `domain`"; `domain` is the primary unique identifier. Key properties named in docs: `name`, `domain`, `lifecyclestage` (internal names), `createdate`, `hs_lastmodifieddate`, `hs_object_id`, `hubspot_owner_id`, `annualrevenue`. Parent/child company association types 14 and 13, company to company 450. Full property table: NOT READ (tool). Source: R crm/objects/companies/guide.md.

### c. Contacts

- Object `0-1`. Same endpoint set plus `POST /batch/upsert`, `POST /gdpr-delete`, `POST /merge`. Create needs at least one of `email`, `firstname`, `lastname`. Key properties: `email`, `firstname`, `lastname`, `lifecyclestage` (`subscriber, lead, marketingqualifiedlead, evangelist, salesqualifiedlead, opportunity, customer`; custom stages by internal name), `phone`, `mobilephone`, `jobtitle`, `address, city, state, country, zip`, `hs_timezone`, `hs_additional_emails`, `hubspot_owner_id`, `createdate`, `lastmodifieddate`, `hs_object_id`, `hs_lead_status`. Source: R crm/objects/contacts/guide.md, merge-contacts.md. Merge extra: error 414 "Cannot have more than 250 identities on a profile".

### d. Leads

- Leads are a separate object `0-136` (not a contact status). Contacts also have `lifecyclestage` and `hs_lead_status`. Endpoints `/crm/objects/2026-09/leads` (list, get, create, update, delete, batch, search, merge). Create requires `hs_lead_name` and an association to an existing contact; owner "should only be assigned to a user with a seat". Properties: `hs_lead_name`, `hs_lead_type`, `hs_lead_label` (status, editable list). Scopes `crm.objects.leads.read|write`, Sales Hub Professional or Enterprise. Leads have pipelines (up to 30 stages). Association types: contact to lead 609, company to lead 611, deal to lead 1038. Source: R crm/objects/leads/guide.md, scopes.md, pipelines guide.
- Lead conversion endpoint or procedure: NOT STATED IN DOCS (checked leads guide; searched for "convert").

### e. Deals, pipelines, stages

- Deal object `0-3`. Endpoints `/crm/objects/2026-09/deals`, `/{id}`, batch, `/search`, `POST /merge`. Create should include `dealname`, `dealstage`, and `pipeline` if multiple (default pipeline otherwise). Other property names in docs: `amount`, `closedate`, `hubspot_owner_id`. "You must use the internal ID of a deal stage or pipeline". Associations: deal to contact 3, deal to company 341, primary company 5, deal to line item 19, deal to deal 451. Source: R crm/objects/deals/guide.md, search-the-crm.md.
- Pipelines API (R crm/pipelines/guide.md): `GET /crm/pipelines/2026-09/{objectType}` (e.g. `0-3`), `/{pipelineId}`, `/{pipelineId}/stages`, `/stages/{stageId}`; create `POST`, replace `PUT`, update `PATCH`, delete `DELETE`. Pipeline: `id`, `label`, `displayOrder`, `stages[]`, `archived`, `createdAt`, `updatedAt`. Stage: `id`, `label`, `displayOrder`, `metadata` (map string to string), `archived`, `writePermissions`, timestamps. Stage ids are internal (`stageId`).
- Probability and won/lost: for deals `metadata.probability` is required, value "between `0.0` (Closed Lost) and `1.0` (Closed Won)". Tickets use `metadata.ticketState` `OPEN` or `CLOSED`. A separate boolean won/lost metadata key or deal property (e.g. `hs_is_closed_won`) is NOT READ (tool; object definition tables).
- Stage count limits: deal, ticket, custom object pipelines up to 100 stages; appointment, course, listing, lead, order, service up to 30.
- 2026-09 delete behavior: deleting a pipeline or stage in use is blocked ("validation error") unless `validateDealStageUsagesBeforeDelete=false` (deals) or `validateReferencesBeforeDelete=false`.
- Amount and currency, close date type: `amount` and `closedate` named; types and currency property name NOT READ (tool).
- Forecasts, deal splits, goals exist as separate objects (`deal_split`, `forecasts`, `goals` scopes `crm.objects.goals.read`).

### f. Activities

- Separate objects, all generic CRM objects with search: calls `0-48`, emails `0-49`, meetings `0-47`, notes `0-46`, tasks `0-27`, communications `0-18` (SMS, WhatsApp, LinkedIn), postal mail `0-116`. Paths `/crm/objects/2026-09/{notes|tasks|calls|meetings|emails}`. Each: list, get, create, update (`PATCH`), delete, batch, search. Source: R crm/activities/*/guide.md.
- Common: `hs_timestamp` (required; Unix ms or UTC; for tasks the due date), `hubspot_owner_id`, `hs_attachment_ids` (semicolon list of file ids).
- Notes: `hs_note_body` (max 65,536 chars). Tasks: `hs_task_subject`, `hs_task_body`, `hs_task_status` (`COMPLETED`, `NOT_STARTED`), `hs_task_priority` (`LOW, MEDIUM, HIGH`), `hs_task_type` (`EMAIL, CALL, TODO`), `hs_task_reminders` (ms). Task series and subtasks endpoints exist.
- Calls: `hs_call_body`, `hs_call_direction` (`INBOUND`, `OUTBOUND`), `hs_call_disposition` (GUID), `hs_call_duration` (ms), `hs_call_status` (`BUSY, CALLING_CRM_USER, CANCELED, COMPLETED, CONNECTING, FAILED, IN_PROGRESS, NO_ANSWER, QUEUED, RINGING`), `hs_call_from_number`, `hs_call_to_number`, `hs_call_recording_url` (https only), `hs_call_title`, `hs_call_source`, `hs_activity_type`.
- Meetings: `hs_meeting_title`, `hs_meeting_start_time`, `hs_meeting_end_time`, `hs_meeting_body`, `hs_meeting_location`, `hs_meeting_outcome` (scheduled, completed, rescheduled, no show, canceled), `hs_meeting_external_url`, `hs_internal_meeting_notes`, transcript and notetaker fields.
- Emails: `hs_email_direction` (`EMAIL`, `INCOMING_EMAIL`, `FORWARDED_EMAIL` ...), `hs_email_subject`, `hs_email_text`, `hs_email_html`, `hs_email_status` (`BOUNCED, FAILED, SCHEDULED, SENDING, SENT`), `hs_email_headers` (JSON string that fills from/to read-only fields). For account-level or service-key access use scope `sales-email-read`. These objects log emails; they do not send mail (sending is a separate Marketing transactional API, not read).
- Linking: pass `associations` on create (`to.id`, `types[{associationCategory, associationTypeId}]`) or associate later. Type ids (contact side): call 193, email 197, meeting 199, note 201, task 203; company side: call 181, email 185, meeting 187, note 189, task 191; deal side: call 205, email 209, meeting 211, note 213, task 215. Source: associations guide.
- Association fetch: use `associations=contact` on get/list or Associations API.

### g. Products, line items

- Products `0-7`: `/crm/objects/2026-09/products` (list, get, create, update, delete, batch, search, merge). "Products can't be associated with other objects". Properties: `name`, `description`, `price`, tiered pricing `hs_pricing_model` (`volume`, `graduated`, `stairstep`), `hs_tier_ranges`, `hs_tier_prices` (JSON strings), recurring billing `recurringbillingfrequency`, `hs_recurring_billing_period`. There is no price book object in the pages read: price books NOT STATED IN DOCS (in the 2026-09 object index "Price Books" and "Price Book Items" appear as objects with batch endpoints, `/crm/objects/2026-09/price_books` style path not read: NOT READ).
- Line items `0-8`: `/crm/objects/2026-09/line_items` (CRUD, batch, search, merge). Create with `hs_product_id` to base on a product, else standalone (`name`, `quantity`, `price`). `hs_tax_rate_group_id`. "Line items belong to one single parent object": associate one set per deal or quote. Deal to line item type 19. `recurringbillingfrequency` values `weekly, biweekly, monthly, quarterly, per_six_months, annually, per_two_years ... per_five_years`; `hs_recurring_billing_period` ISO 8601 duration. Source: R crm/objects/products/guide.md, line-items/guide.md.

### h. Associations

- Many to many, with optional labels, between any objects, including same object pairs (contact to contact, company to company). Source: R crm/associations/associate-records/guide.md.
- v4-style endpoints (2026-09): unlabeled `PUT /crm/objects/2026-09/{fromObjectType}/{fromObjectId}/associations/default/{toObjectType}/{toObjectId}`; labeled `PUT /crm/objects/2026-09/{objectType}/{objectId}/associations/{toObjectType}/{toObjectId}` with body array of `{associationCategory, associationTypeId}`; read `GET /crm/objects/2026-09/{from}/{id}/associations/{to}`; remove all `DELETE` same path; batch `POST /crm/associations/2026-09/{from}/{to}/batch/{associate/default|create|read|archive|labels/archive}`; labels `GET|POST|PUT /crm/associations/2026-09/{from}/{to}/labels`.
- Categories: `HUBSPOT_DEFINED`, `USER_DEFINED`. Direction matters: each direction has its own `typeId`. Unlabeled associations return `label: null`. "You can create up to 10 association labels between each object pairing". Paired labels use `inverseLabel`. Association limits per type are configurable (`/crm/associations/2026-09/.../limits`). Updating labels: "To replace the existing label, only include the new label"; to append include both.
- Selected HubSpot defined ids: contact to company 279, contact to primary company 1, company to contact 280, company to primary contact 2, contact to deal 4, deal to contact 3, deal to company 341, deal to primary company 5, company to deal 342, primary company to deal 6.
- Single lookup vs many: a contact can have many companies, but "only one can be the primary company". Records per association have "limits" by object and subscription (a record approaching limit report: `POST /crm/associations/2026-09/usage/high-usage-report/{userID}`, "80% or more").
- Batch limits: read 1,000 inputs, create 2,000, archive 100 unique from inputs.
- Associations on create: `associations` array on POST of any object.

### i. Files and attachments

- Files API (R files/guide.md): `POST https://api.hubapi.com/files/2026-09/files` (multipart `file`, `options` JSON with required `access`, e.g. `"PRIVATE"`, optional `ttl`), `POST files/2026-09/files/import-from-url/async` with status task endpoint, download `GET /v3/files/{fileId}/download` (sensitive files need scope `FILE_MANAGER_SENSITIVE_ACCESS`; 429 on download rate limit). Size and type limits are in a knowledge base page (not read).
- Attach to a record: put the file id in `hs_attachment_ids` of a note, call, email or meeting, then associate that engagement to records. A direct "attachments on contact" object: NOT STATED IN DOCS.
- Scopes for the Files API: NOT READ (tool; accordion stripped).

## 12. Known gaps and quirks

- Older paths: all CRM v3/v4 paths are "legacy" but still served; new date-based paths `/crm/objects/2026-09/...` replace `/crm/v3/objects/...`. Plan for the 18 month support window.
- Rate limit numbers differ by app type (110 vs 100 per 10 seconds for marketplace OAuth apps in docs vs README).
- Search: cap 10,000 results; 5 requests per second per account; eventual consistency "a few moments"; archived records excluded; search responses have no rate limit headers. Association search through custom objects unsupported.
- Batch read cannot return associations.
- List endpoints cap at 100 per page (contacts guide), search at 200.
- Merged ids resolve to the surviving record; `id` of merged result may change unless the "Primary ID Preservation" beta is on; both ids in a batch update give `VALIDATION_ERROR` for the second.
- Duplicate line items in batch create are silently merged.
- Notes, tasks, calls: HubSpot ignores read-only and nonexistent properties in updates (no error).
- Email objects log email, not send; account-level tokens need `sales-email-read`.
- `userId` vs owner `id` confusion: assigning ownership with `userId` errors.
- Access tokens do not enforce the installing user's record permissions.
- `423 Locked` during heavy upsert bursts, 2 second delay.
- Data center migration returns `477` with `Retry-After`.
- Sandbox, developer test account expire after 90 days without API calls.
- Webhook `eventId` "not guaranteed to be unique"; ordering not guaranteed; both sides of association change both fire.
- Pipelines 2026-09: delete validation now default-on.
- Product and Services Catalog limits (record counts, associations, custom properties) are in https://legal.hubspot.com/hubspot-product-and-services-catalog (not read).
- Unstated items, listed once: refresh token lifetime/rotation; PKCE; sandbox host; lead conversion; numeric search delay; ETag; duplicate create error code; deal currency fields; won/lost flag; price books; developer fee; marketplace fee; upsert for non-contact objects; scopes for activity objects and the Files API.

## 13. Official SDKs

- Official clients (D developer-tooling/sdks/): Node, PHP, Python, Ruby (docs index). Others on GitHub: java, go, dotnet repos exist under github.com/HubSpot (no latest release found via releases API for java, go, dotnet).
- Node/TypeScript: https://github.com/HubSpot/hubspot-api-nodejs , npm `@hubspot/api-client`, written in TypeScript with types, latest release `14.1.3` published 2026-11-02 (GitHub releases); npm latest `14.1.3`, npm package modified 2026-11-24. Repo not archived; last push 2026-11-02. License: GitHub shows Apache-2.0; npm metadata shows `ISC` (discrepancy, not resolved).
- Client features per README: `new hubspot.Client({ accessToken })` (private app token or OAuth access token), `developerApiKey`, `basePath`, custom headers, `hubspotClient.oauth.tokensApi.create(...)`, built-in rate limiter (bottleneck) with default limiter options, retry options, `hubspotClient.crm.contacts.basicApi`, `searchApi`, `batchApi`, `associations`, webhook signature helper `Signature.isValid`. The README text says OAuth apps limit "100 requests every 10 seconds" (see section 5).
- Python `hubspot-api-python` v13.0.0 (2026-11-02), PHP `hubspot-api-php` 15.1.0 (2026-11-02), Ruby `hubspot-api-ruby` v20.1.0 (2026-11-02).
- Do the SDKs already target 2026-09 paths: NOT READ (SDK release notes not read). The SDK version line is semver (14.x) separate from API date versions.
- OpenAPI: https://github.com/HubSpot/HubSpot-public-api-spec-collection , top folder `PublicApiSpecs` (Account, Analytics, Auth, Automation, Business Units, CMS, CRM, Commerce, Communication Preferences, Conversations, Data Studio, Developers, Events, Files, Marketing, Meta, Scheduler, Settings, Test, Webhooks Journal, Webhooks), layout `PublicApiSpecs/<Area>/<Api>/Rollouts/<rolloutId>/<version>/<name>.json` with versions `2026-09`, `2026-03`, `2025-09`, `v3`. Latest commit seen 2026-12-11. The Pipelines 2026-09 spec and the Contacts 2026-09 spec were downloaded and read (OpenAPI 3.0.1).

## 14. Sources (every URL read)

- https://developers.hubspot.com/docs/api-reference/latest/overview.md (and the .html overview, rendered large; only .md used)
- https://developers.hubspot.com/docs/llms.txt
- https://developers.hubspot.com/docs/_llms/apis/2026-09.txt
- https://developers.hubspot.com/docs/_llms/apis/2026-09/crm.txt
- https://developers.hubspot.com/docs/_llms/apis/2026-09/crm/objects.txt
- https://developers.hubspot.com/docs/_llms/apps/platform.txt
- https://developers.hubspot.com/docs/developer-tooling/platform/usage-guidelines.md
- https://developers.hubspot.com/docs/developer-tooling/platform/versioning.md
- https://developers.hubspot.com/docs/developer-tooling/platform/apis-by-tier.md
- https://developers.hubspot.com/docs/getting-started/account-types.md
- https://developers.hubspot.com/docs/developer-tooling/sdks/node.md
- https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/overview.md
- https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/oauth/working-with-oauth.md
- https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/scopes.md
- https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/request-validation.md
- https://developers.hubspot.com/docs/apps/developer-platform/add-features/configure-webhooks.md
- https://developers.hubspot.com/docs/apps/developer-platform/list-apps/listing-your-app/app-marketplace-listing-requirements.md
- https://developers.hubspot.com/docs/api-reference/error-handling.md
- https://developers.hubspot.com/docs/api-reference/latest/authentication/manage-oauth-tokens.md
- https://developers.hubspot.com/docs/api-reference/latest/authentication/oauth-tokens/token-introspect.md
- https://developers.hubspot.com/docs/api-reference/latest/authentication/oauth-tokens/revoke-token.md
- https://developers.hubspot.com/docs/api-reference/latest/account/account-information/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/account/account-information/get-account-details.md
- https://developers.hubspot.com/docs/api-reference/latest/crm/understanding-the-crm.md
- https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm.md
- https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/guide.md , merge-contacts.md , create-contact.md , object-definition.md (empty tables)
- https://developers.hubspot.com/docs/api-reference/latest/crm/objects/companies/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/crm/objects/deals/guide.md , object-definition.md (empty tables)
- https://developers.hubspot.com/docs/api-reference/latest/crm/objects/leads/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/crm/objects/line-items/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/crm/objects/products/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/crm/objects/users/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/crm/owners/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/crm/pipelines/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/crm/properties/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associations-schema/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/crm/activities/notes/guide.md , tasks/guide.md , calls/guide.md , meetings/guide.md , emails/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/crm/imports/guide.md , exports/guide.md , limits-tracking/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/files/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/webhooks/guide.md
- https://developers.hubspot.com/docs/api-reference/legacy/webhooks/guide.md
- https://developers.hubspot.com/docs/api-reference/latest/webhooks-journal/guide.md , journal-entries/guide.md , subscriptions/guide.md
- https://raw.githubusercontent.com/HubSpot/HubSpot-public-api-spec-collection/main/PublicApiSpecs/CRM/Contacts/Rollouts/321895/2026-09/contacts.json
- https://raw.githubusercontent.com/HubSpot/HubSpot-public-api-spec-collection/main/PublicApiSpecs/CRM/Pipelines/Rollouts/321972/2026-09/pipelines.json
- https://api.github.com/repos/HubSpot/HubSpot-public-api-spec-collection (contents listings, commits)
- https://api.github.com/repos/HubSpot/hubspot-api-nodejs (repo, releases/latest); https://api.github.com/repos/HubSpot/hubspot-api-python|php|ruby|java|go|dotnet/releases/latest
- https://registry.npmjs.org/@hubspot/api-client (version, license, modified)

Not read, flagged in text: legacy private apps overview, user-level apps, forecasts, lists, custom objects guide, product and services catalog, Playwright-only JS pages (object definitions), `apis-by-tier` table, activity "Required Scopes" accordions.
