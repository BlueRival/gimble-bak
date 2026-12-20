# Pipedrive API: facts from official sources

Fact gathering only. Retrieved 2026-12-13.
Abbreviations: RD = https://pipedrive.readme.io/docs/<page> (developer docs, fetched as .md); V1 = https://developers.pipedrive.com/docs/api/v1/openapi.yaml; V2 = https://developers.pipedrive.com/docs/api/v2/openapi.yaml; CL = https://developers.pipedrive.com/changelog; GH = https://github.com/pipedrive/client-nodejs (raw files). Downloads are in dl-pipedrive/ (never executed).

## 1. Product and API identity

- Product: Pipedrive (sales CRM). Plans named in the token budget table: Lite, Growth, Premium, Ultimate (RD core-api-concepts-rate-limiting).
- API: Pipedrive REST API, two versions live side by side. V1 spec: "title: Pipedrive API v1, version: 1.0.0, servers: https://api.pipedrive.com/v1" (V1). V2 spec: "title: Pipedrive API v2, version: 2.0.0, servers: https://api.pipedrive.com/api/v2" (V2).
- Per-company hosts: docs use "https://{COMPANYDOMAIN}.pipedrive.com/api/v1/..." and ".../api/v2/deals" (RD core-api-concepts-pagination, core-api-concepts-authentication). In v2 "Only /api/v2/... prefix is supported. Previously both /api/v1/... and /v1/... could be used." (RD pipedrive-api-v2-migration-guide).
- Sandbox: no separate sandbox host. A "developer sandbox account" is "essentially like a regular Pipedrive company account", "limited to 5 seats by default" (RD developer-sandbox-account). OAuth host: https://oauth.pipedrive.com (RD marketplace-oauth-authorization).
- Style: REST, JSON, UTF-8 ("Our API supports UTF-8 for character encoding", RD core-api-concepts-about-pipedrive-api). Success envelope: {success, data, additional_data}.
- Version pinning: none. v1 and v2 are chosen by URL path. NOT STATED IN DOCS: any date-based or header-based version pinning (checked RD about-pipedrive-api, pipedrive-api-v2).
- v2 availability (RD pipedrive-api-v2, updated 2025-12-10): Activities, Deals, Deal Followers, Deal Products, Fields (Activity/Deal/Organization/Person/Product), Organizations, Organization Followers, Persons, Person Followers, Products, Product Followers, Product Variations, Pipelines and Stages, User Followers, Search. V2 spec also contains Projects, boards, phases, tasks, deal installments, deal discounts, deal product fields, lead search, lead and deal conversion (V2 paths).
- v1 deprecation: "The corresponding v1 APIs will then be marked for deprecation and have a grace period of at least 1 year" (RD pipedrive-api-v2). Changelog entry dated Aug 1st 2026 (announced July 29, 2026): "Reminder: Deprecated API v1 endpoints are now out of support". Text: "Although these endpoints may remain functional, Pipedrive no longer provides technical support, maintenance, bug fixes, or service-level guarantees for them. Their continued availability and behavior are not guaranteed, and they may be changed or removed without further notice." (https://developers.pipedrive.com/changelog/post/deprecated-apiv1-endpoints-become-out-of-support). The date the original deprecation was announced is NOT READ (the earlier changelog post is not in the first changelog page; changelog has 23 pages, only page 1 read).
- Deprecated v1 endpoints listed there (replacement is the v2 endpoint of the same name): activities (GET list, GET collection, GET id, POST, PUT id, DELETE id, DELETE bulk); deals (GET, GET collection, GET id, GET search, POST, PUT, DELETE id, DELETE bulk, GET deals/{id}/activities -> /api/v2/activities?deal_id, GET deals/{id}/persons -> /api/v2/persons?deal_id, GET deals/{id}/products); persons (GET, collection, id, search, POST, PUT, DELETE, bulk DELETE, GET persons/{id}/deals, /activities); organizations (GET, collection, id, search, POST, PUT, DELETE, bulk DELETE, /deals, /activities, /persons); products (GET, id, search, POST, PUT, DELETE); pipelines (GET, id, POST, PUT, DELETE); stages (GET, id, POST, PUT, DELETE, bulk DELETE); GET itemSearch; GET itemSearch/field.
- V1 spec marks as deprecated: channels add/delete, conversation delete, deals/summary, deals/timeline, deals/{id}/changelog, pipelines/{id}/movement_statistics, GET tasks (V1 "deprecated: true"). The current V1 spec no longer lists deals, persons, organizations, activities, pipelines, stages or products CRUD at all.

## 2. Developer access

- Developer sandbox account: form at https://developers.pipedrive.com/ ; gives Developer Hub access (RD developer-sandbox-account). Inactive accounts are deleted: "You haven't created any apps in 45 days since you signed up OR You haven't published a public app/made a private app live within six months".
- Personal API token: any user can use their own token (RD core-api-concepts-authentication). Which paid plans include API access: NOT STATED IN DOCS (pages checked: rate-limiting, authentication, about-pipedrive-api). The rate-limit page implies every plan (Lite to Ultimate) has a token budget.
- Private app (aka internal app): "enable you to share your integration with any user/company in Pipedrive via a direct, unlisted installation link" (RD marketplace-registering-a-private-app). No Marketplace review is stated for private apps; "Submitting the app is unnecessary if it's only used internally" (RD marketplace-app-approval-process).
- Public Marketplace app: must pass an approval process; "Pipedrive marketplace is going through some changes so app reviews take longer. We recommend publishing your app as a private app to use and distribute it with your customers immediately." Requires agreeing to the Developer Partner Agreement. "Using OAuth 2.0 is necessary for developing apps that are available in the Pipedrive Marketplace." (RD marketplace-oauth-authorization). AI agent may review submissions.
- Fees for apps or API access: NOT STATED IN DOCS (pages checked: approval process, private app, sandbox). Extra budget is sold as "API Token top-ups" (RD rate-limiting).

## 3. Authentication

- Two methods (RD core-api-concepts-authentication, updated 2026-01-05):
  - API token: header "x-api-token: <token>" on every request. "an API token is tied to a specific user and company, giving access to all user's data. You can only have one active API token at any time. If you change the API token, all existing integrations using this API token will not be able to make successful requests." Where to find: RD how-to-find-the-api-token (NOT READ in detail).
  - OAuth 2.0 authorization code flow (RD marketplace-oauth-authorization, updated 2026-06-09).
- Authorize URL: GET https://oauth.pipedrive.com/oauth/authorize?client_id=...&redirect_uri=...&state=... (client_id and redirect_uri required, state optional).
- Authorization code expires in 5 minutes. Token URL: POST https://oauth.pipedrive.com/oauth/token, content-type application/x-www-form-urlencoded, HTTP Basic auth with client_id:client_secret (body credentials allowed but "not recommended"). Body: grant_type=authorization_code, code, redirect_uri.
- Token response keys: access_token, token_type ("Always bearer"), refresh_token, scope, expires_in, api_domain. Use header "Authorization: Bearer <access_token>".
- Access token lifetime: "access_token expires after 60 minutes" (refresh section); expires_in gives the TTL. Store tokens in at least varchar(768).
- Refresh: POST same token URL with grant_type=refresh_token and refresh_token. "refresh_token will expire if it isn't used in 60 days. Each time refresh_token is used, its expiry date is reset back to 60 days." Refresh response returns "The same refresh token" with expiry extended by 60 days (so no rotation of the value). If expired the whole install flow must restart.
- Scopes (RD marketplace-scopes-and-permissions-explanations): base (always on), admin, deals:read/full, mail:read/full, activities:read/full, contacts:read/full, products:read/full, deal-fields:full, project-fields:full, product-fields:full, contact-fields:full, users:read, recents:read, search:read, leads:read/full, goals:read/full, projects:read/full, webhooks:read/full. Scopes seen in specs: persons, organizations, notes via contacts:* and deals:_; activity types via activities:_; users list via users:read; leads via leads:_; GET /files needs deals, activities or contacts scope; organization relationships via contacts:_; POST /notes via deals:full or contacts:full; stages and pipelines write via admin (scope page lists POST /stages under admin); pipeline and stage read via deals:read/full (V2). Scope needed for lead to deal conversion: NOT STATED IN DOCS (not read in the V2 operation security block).
- PKCE: NOT STATED IN DOCS (grep of oauth, oauth-api, approval pages for pkce, code_challenge: no hit). Token revoke endpoint: NOT STATED IN DOCS (same pages). Other grants (client credentials): NOT STATED IN DOCS.
- Tip in docs: "create-pipedrive-app generates the full OAuth flow including the HMAC-signed state parameter" (CLI; RD create-pipedrive-app-cli, not read).
- Account data host: the token response api_domain is "The base URL path, including the company_domain, where the requests can be sent to." (RD marketplace-oauth-authorization). Also "company_domain will be a part of the api_domain parameter's value" (RD how-to-get-the-company-domain).

## 4. Tenancy

- One authorization maps to one company account (one Pipedrive company, one subdomain) and one user. API token: "tied to a specific user and company". OAuth: access_token bound to the user who installed and the company; scopes bound at install.
- Identifier: company_domain (subdomain, e.g. {COMPANYDOMAIN}.pipedrive.com) from api_domain in the token response, or from GET /v1/users/me ("find the company_domain in the JSON output"), or from the web app URL (RD how-to-get-the-company-domain). Numeric company id: webhooks meta has company_id (RD guide-for-webhooks-v2). GET /users/me response fields: RD marketplace-getting-user-data (NOT READ).
- Can one token reach several accounts: NOT STATED IN DOCS explicitly. Docs state tokens belong to one company; the budget note says "Exceeding the token budget on one account will not impact other accounts using the same application" (RD guide-for-optimizing-api-usage), which implies one app serves many accounts with separate tokens.
- Regional or per-instance hosts: NOT STATED IN DOCS beyond the per-company api_domain (pages checked: oauth, about-api).

## 5. Rate limits and concurrency (RD core-api-concepts-rate-limiting, updated 2026-09-17)

- Token-based daily budget per company, shared by all users and by API-token and OAuth traffic; UI actions do not count. Formula: "30,000 base tokens x subscription plan multiplier x number of seats (+ purchased API Token top-ups)". Multipliers: Lite 1, Growth 2, Premium 5, Ultimate 7. Reset: "midnight at server's timezone" which "may not be aligned with timezone of customer location". Server timezone name: NOT STATED IN DOCS. (Header text says x-daily-requests-left is "calculated in UTC".)
- Token costs per call (table in doc): get single entity 2; get list 20; update single 10; delete single 6; delete list 10; search 40. Per-endpoint costs are in the spec field x-token-cost. V2 examples: GET /deals/{id} 1; GET /deals list 10; POST/PATCH 5; DELETE 3; GET /deals/archived 50; search endpoints 20; GET /stages and /pipelines list 5; lead conversion status 40 (V2). V1 examples: GET /leads 20; GET /leads/{id} 2; POST /leads 10; DELETE /leads/{id} 6; GET /notes 20; GET /users 20; GET /users/me 2; merge persons/orgs/deals 40; deal flow 40; GET /webhooks 10.
- Burst limits: per token (not per company), rolling 2 second window. API token: Lite 20, Growth 40, Premium 100, Ultimate 120 requests per 2 seconds. OAuth apps: Lite 80, Growth 160, Premium 400, Ultimate 480 per 2 seconds. Search API: 10 requests per 2 seconds for every plan and auth type.
- Exceeded budget: HTTP 429 until reset. Notifications by email to admins at 75% and 100%. Persistent traffic after 429 from api_token integrations: HTTP 403 with a Cloudflare HTML error page ("Only the high volume traffic coming from api_token integrations will be blocked").
- Headers: x-ratelimit-limit (max requests per 2-second window), x-ratelimit-remaining, x-ratelimit-reset ("remaining window before the rate limit resets"), x-daily-requests-left (POST/PUT remaining for the day, UTC, api_token requests only). A header giving the remaining daily token budget: NOT STATED IN DOCS. Retry-After header: NOT STATED IN DOCS.
- Usage dashboard: "API Usage Dashboard" in Company Settings. Outgoing webhooks are not subject to the API rate limit (RD guide-for-webhooks-v2).
- Concurrency limit (parallel connections): NOT STATED IN DOCS.

## 6. Pagination, filtering, search, incremental sync

- Cursor pagination (RD core-api-concepts-pagination): all v2 list endpoints plus v1 GET /activities/collection, /deals/collection, /organizations/collection, /persons/collection, deal/person/organization changelog and participantsChangelog, projects, projectTemplates, tasks. Params: cursor (opaque string) and limit (default 100, "maximum limit value is 500"). Response: additional_data.next_cursor, null at the end.
- Offset pagination (rest of v1 GETs): start (default 0) and limit (default 100, max 500). Response: additional_data.pagination {start, limit, more_items_in_collection, next_start}.
- V2 list filters (V2 getDeals, getPersons, getActivities): filter_id, ids (up to 100), owner_id, org_id, person_id, deal_id, pipeline_id, stage_id, status, updated_since, updated_until, sort_by (id, update_time, add_time; activities also due_date; stages also order_nr), sort_direction (asc, desc), include_fields, custom_fields (max 15 keys), include_option_labels, include_labels, limit, cursor. If filter_id is given the other filters are ignored.
- Incremental sync: updated_since ("update_time later than or equal to") and updated_until ("earlier than"), RFC3339 without fractional seconds, e.g. 2025-01-01T10:20:00Z (V2). V1 GET /leads has updated since filter in ISO 8601. V1 GET /recents: since_timestamp "in UTC. Format: YYYY-MM-DD HH:MM:SS", scopes recents:read and search:read (V1).
- Deleted records: DELETE only "Marks ... as deleted. After 30 days, the ... will be permanently deleted" (V2 deletePerson, deleteDeal, deleteOrganization). Deals: status=deleted "deals that have been deleted up to 30 days ago will be included" (V2 getDeals); PATCH /deals/{id} with is_deleted=false restores a deal (changelog GH 36.3.1). Listing deleted persons, organizations or activities through v2: NOT STATED IN DOCS (V2 getPersons has no status or is_deleted param; entities carry an is_deleted field). Webhooks report delete events (section 7). Merged records: webhook delete event carries merged_to_id, change event carries merged_from_id (RD guide-for-webhooks-v2).
- Archived deals: GET /deals/archived (V2, cost 50). Leads: GET /leads/archived (V1).
- Search (V2): GET /itemSearch, /itemSearch/field, /deals/search, /persons/search, /organizations/search, /products/search, /leads/search. Term min 2 characters (1 with exact_match), max 100 ("The search term has to be URL encoded"). Search limit param max 100. Searchable custom field types: address, varchar, text, varchar_auto, double, monetary, phone. Persons searched by name, email, phone, notes, custom fields. organization_id filter has "upper limit of found persons ... 2000". Burst 10 per 2 seconds, cost 20 (v2) or 40 (v1).
- Query language (SOQL-like): none. Saved filters (filter_id) are the nearest thing; endpoints in V1 /filters (not read in detail). Bulk APIs: bulk delete (DELETE /v1/deals?ids=...), bulk add deal products (POST /deals/{id}/products/bulk), GET /deals/products and /deals/installments take several deal ids (V2). General bulk export or batch endpoint: NOT STATED IN DOCS.

## 7. Webhooks and change events (RD guide-for-webhooks-v2, updated 2026-07-28)

- Two kinds: general webhooks (per user, via UI or POST /v1/webhooks) and app-specific webhooks (RD webhooks-for-apps, Marketplace apps only). Default version for new webhooks is 2.0 ("If the version parameter value is not specified, 2.0 will be used").
- Create: POST /v1/webhooks body subscription_url (required, public, no redirect, not a Pipedrive API URL), event_action (create, change, delete, *), event_object (activity, board, deal, deal_installment, deal_product, lead, note, organization, person, phase, pipeline, product, project, stage, task, user, *), version (1.0, 2.0), user_id, http_auth_user, http_auth_password, name. Scope webhooks:full. Limit: "40 different webhooks per user"; HTTP 422 "Webhooks limit reached".
- Permission: each event is checked against the webhook user's permissions; use a top-level admin user_id to see all.
- Payload (full snapshot, not thin): {"meta": {action, entity, company_id, correlation_id, entity_id, id, is_bulk_edit, timestamp, type (general|application), user_id, version, webhook_id, webhook_owner_id, change_source (app|api), attempt, host, permitted_user_ids, merged_to_id, merged_from_id}, "data": ..., "previous": ...}. create: data = current state, previous null; change: data current, previous = changed fields only; delete: data null, previous = last state. In data only crucial fields plus ids of related entities; other fields must be fetched via API. Webhooks v2 sends one change webhook per edit (no deduplication needed).
- Signature verification: NOT STATED IN DOCS. Only HTTP basic auth to the subscriber (http_auth_user and http_auth_password) is documented (pages checked: guide-for-webhooks-v2, webhooks-v2-migration-guide, webhooks-for-apps; grep signature, hmac, secret).
- Delivery: any 2XX is success. Timeout 10 seconds. Retries: 3 more times after 3, 30 and 150 seconds ("attempt" 1 to 4). Ban system: ban counter +1 on every failed first attempt; at 10, webhook is banned for 30 minutes and "the webhook's event message is lost"; no successful delivery for 3 consecutive days deletes the webhook. Delivery order guarantee: NOT STATED IN DOCS.
- Webhooks v1 deprecation or removal date: NOT READ (RD webhooks-v2-migration-guide is 62 KB; only grepped for deprecat and dates, none found in the matched lines).

## 8. Errors

- Error shape (V2, e.g. getConvertResponse and 404): {"success": false, "error": "Entity was not found", "error_info": "Object was not found.", "data": null, "additional_data": ...}. V1 spec also shows an "error code sent by the API" field (errorCode) on some responses.
- Status codes (RD core-api-concepts-http-status-codes): 200, 201, 400 request not understood, 401 invalid API token, 402 company account not open (trial expired, no payment details), 403 request not allowed or "User account has reached a limit for an entity", 404 resource unavailable, 405, 410 old resource permanently gone, 415 "Feature is not enabled", 422 "Webhooks limit reached", 429 rate limit exceeded, 500, 501, 503 scheduled maintenance. Dedicated 409 conflict or duplicate code: NOT STATED IN DOCS. Validation errors in v2 use stricter validation (numeric fields no longer coerce strings; booleans only true or false) per RD pipedrive-api-v2-migration-guide; exact status for validation errors: NOT STATED IN DOCS (400 is "Bad Request").
- Fields gated by company setup return 403: person im, postal_address, notes, birthday, job_title "returns a 403" unless contact sync is enabled (V2 addPerson).

## 9. Data conventions

- IDs: integers for deals, persons, organizations, activities, pipelines, stages, products, users, notes, files. Leads: UUID ("The unique ID of the lead in the UUID format", V1). Custom field keys: 40-character hashes.
- Money: v2 deal has value (number) and currency (string, code); arr, mrr, acv numbers. Lead value is an object {"amount": 200, "currency": "EUR"}. Monetary custom field in v2: {"value": 2300, "currency": "EUR"}; in v1 it is two root keys key and key_currency. GET /currencies lists supported currencies ("code ... should be used when saving monetary values"). Default currency per user (users have default_currency). Multi-currency conversion or exchange rate fields: NOT STATED IN DOCS (pages checked: rate fields absent in Deal schema).
- Dates and times: v2 timestamps "RFC 3339 format (e.g. 2024-01-01T00:00:00Z or ...000Z)"; v1 uses "YYYY-MM-DD HH:MM:SS" (UTC, see recents; v1 leads use ISO 8601). Activities have due_date and due_time (strings) and duration.
- v2 bool and number strictness as above. v2 HTTP method for updates is PATCH (v1 PUT).
- Optimistic concurrency (ETag, version, If-Match): NOT STATED IN DOCS (grep etag and if-match in V2: 0 hits).
- Upsert by external id: NOT STATED IN DOCS. Records carry origin, origin_id (set at creation by Pipedrive; origin_id may be sent by an integration per the lead description "The optional ID to further distinguish the origin") and channel, channel_id on deals and leads; they are not documented as lookup keys.
- Duplicate detection rules: NOT STATED IN DOCS in the pages read. Merging: see 11.

## 10. Metadata and custom fields

- Field metadata endpoints: V2 GET /dealFields, /personFields, /organizationFields, /productFields, /activityFields (+ /dealProductFields) with get one by field_code, POST, PATCH, DELETE, and options endpoints (add, update, delete options in bulk). V1 also has /leadFields, /noteFields, /projectFields (V1 spec lists them; not read in detail).
- Custom fields exist on deals, organizations, persons, products, projects, and activities (activityFields in V2). "Leads inherit all deals' custom fields" (RD custom-fields); leads have no separate set.
- Key: 40-character random hash, differs per account; field name can be renamed but the key cannot. "custom fields cannot be duplicated to multiple different Pipedrive accounts".
- V2 record shape: "Entity custom fields have been moved to a separate custom_fields object", e.g. "custom_fields": {"<hash>": {"value": 2300, "currency": "EUR"}}. V1 shape: hash at root of the record, with suffixed sub-keys (e.g. <hash>_currency). V2 list param custom_fields limits keys returned (max 15); include_option_labels=true returns {id, label} instead of plain option ids.
- 16 field types (RD core-api-concepts-custom-fields): varchar (text up to 255), varchar_auto, text (large text, up to 65k chars per V2 spec), double (numeric, precision up to 16 decimals), monetary, set (multiple options, max 10,000 options), enum (single option, max 10,000), user, org, people, phone, time, timerange, date, daterange, address. V2 add-field enum lists: varchar, text, double, phone, date, daterange, time, timerange, set, enum, varchar_auto, address, monetary, org, people, user.
- Field options: array of {label} on create (required for enum and set), option ids returned and used in record values. V2 field definitions include UI visibility, important-at-stage and required-at-stage settings (deal fields).
- Custom objects: NOT STATED IN DOCS (pages checked: custom-fields, pipedrive-api-v2 list).

## 11. Objects

a. Users and owners (and teams)

- Object "users". V1 (V1 spec): GET /users (users:read), GET /users/{id}, GET /users/me, GET /users/find, POST /users, PUT /users/{id}, GET /users/{id}/permissions, /roleAssignments, /roleSettings. Fields: id, name, default_currency, locale, lang, email, phone, activated, last_login, created, modified, has_created_company, access[], active_flag, timezone_name, timezone_offset, role_id, icon_url, is_you, is_deleted. A v2 users list: NOT STATED IN DOCS (V2 spec has only user followers; the Node SDK has a users-api.ts in v2 folder, GH).
- Owner references are integer owner_id (or user_id) on records.
- Teams: V1 /legacyTeams (list users of a team, add users, delete users, teams of a user), cost 10 to 20 (V1). Newer teams API: NOT STATED IN DOCS.
  b. Organizations (companies)
- Name "organizations". V2: GET /organizations, POST, GET/PATCH/DELETE /organizations/{id}, GET /organizations/search, followers endpoints. V1: PUT /organizations/{id}/merge, flow, changelog, files, mailMessages, permittedUsers, GET /organizations/collection (deprecated).
- Fields (V2): id, name, owner_id, add_time, update_time, is_deleted, visible_to, address (object), label_ids, website, linkedin, industry, annual_revenue, employee_count, custom_fields.
- Org-to-org relationships: V1 /organizationRelationships (list for an org, create, get, update, delete; scopes contacts:*).
  c. Persons (contacts)
- Name "persons". V2: GET /persons, POST, GET/PATCH/DELETE /persons/{id}, /persons/search, followers, GET /persons/{id}/picture. V1: PUT /persons/{id}/merge, flow, changelog, files, mailMessages, permittedUsers, products, picture add/delete.
- Fields (V2): id, name, first_name, last_name, owner_id, org_id (single), add_time, update_time, emails[] and phones[] (arrays), is_deleted, visible_to, label_ids, picture_id, custom_fields; only with contact sync: postal_address, notes, im, birthday, job_title; track_open and track_click (no_preference_set, consent_given, consent_declined) if the email tracking consent setting is enabled (GH 37.0.0). Optional include_fields: next_activity_id, last_activity_id, open_deals_count, closed_deals_count, won_deals_count, lost_deals_count, activities_count, notes_count, files_count, followers_count, last_incoming_mail_time, last_outgoing_mail_time, marketing_status, doi_status, smart_bcc_email.
- Create requires name, or both first_name and last_name (V2 addPerson x-tool-description).
  d. Leads
- Separate object "leads" (V1 spec: tag Leads; "leads do not have a separate set of custom fields, instead they inherit the custom fields' structure from deals"). V1: GET /leads (offset pagination limit/start, owner_id, person_id, organization_id, filter_id, updated since, include converted via a flag, sort), POST /leads, GET/PATCH/DELETE /leads/{id}, GET /leads/archived, GET /leads/search (v1) and V2 /leads/search, lead labels (/leadLabels CRUD), /leadSources (read), /leadFields, scopes leads:read and leads:full. Default sort oldest first.
- Lead fields: id (UUID), title, owner_id, creator_id, label_ids (UUIDs), person_id, organization_id, source_name, origin, origin_id, channel, channel_id, source_deal_id (deal the lead was converted from), deal_id (deal the lead was converted to, null unless converted), is_archived, archive_reason, was_seen, value {amount, currency}, expected_close_date (YYYY-MM-DD), next_activity_id, add_time, update_time (ISO 8601), visible_to (1 owner and followers, 3 entire company), cc_email. A lead has no stage and no pipeline; status values: NOT STATED IN DOCS beyond is_archived.
- Lead to deal conversion (V2): POST /api/v2/leads/{id}/convert/deal "Initiates a conversion... The return value is an ID of a job... Related entities (notes, files, emails, activities, ...) are transferred... If the conversion is successful, the lead is marked as deleted." Poll GET /api/v2/leads/{id}/convert/status/{conversion_id}: status one of not_started, running, completed, failed, rejected; deal id present only when completed; "This data is only temporary and removed after a few days". Reverse: POST /api/v2/deals/{id}/convert/lead (invoices and history are not transferred). Converted leads are returned by GET /leads only with the include-converted flag and keep add_time, with deal_id set.
  e. Deals, pipelines, stages
- Name "deals". V2: GET /deals, POST, GET/PATCH/DELETE /deals/{id}, /deals/archived, /deals/search, followers, products, discounts, installments, convert to lead. V1 still has: PUT /deals/{id}/merge, flow, files, participants, mailMessages, duplicate, permittedUsers, changelog (deprecated).
- Deal fields (V2): id, title, owner_id, person_id, org_id, pipeline_id, stage_id, value (number), currency, add_time, update_time, stage_change_time, is_deleted, is_archived, status (open, won, lost, deleted), probability (integer), lost_reason, visible_to, close_time, won_time, lost_time, expected_close_date, label_ids, origin, origin_id, channel, channel_id, source_lead_id, arr, mrr, acv, custom_fields. Removed from v2 (query related objects instead): person_name, org_name, owner_name, weighted_value, formatted_value, next_activity_*, last_activity_date, active.
- Pipelines (V2): GET/POST /pipelines, GET/PATCH/DELETE /pipelines/{id}. Fields: id, name, order_nr (lowest is default), is_deleted, is_deal_probability_enabled, add_time, update_time. Scopes: deals:read/full; writes need admin.
- Stages (V2): GET/POST /stages (filter pipeline_id), GET/PATCH/DELETE /stages/{id}. Fields: id, order_nr, name, is_deleted, deal_probability (percentage; "Used/shown when the deal weighted values are used"), pipeline_id, is_deal_rot_enabled, days_to_rotten, add_time, update_time. Won and lost are deal statuses, not stages.
  f. Activities (tasks, calls, meetings, notes)
- Activities: one object "activities" for task, call, meeting, deadline, lunch, custom types etc. V2: GET /activities (filters deal_id, lead_id, person_id, org_id, owner_id, done, updated_since/until), POST, GET/PATCH/DELETE /activities/{id}. Fields: id, subject, type (string key of the activity type), owner_id, creator_user_id, update_user_id, is_deleted, add_time, update_time, deal_id, lead_id (string UUID), person_id, org_id, project_id, due_date, due_time, duration, busy, done, marked_as_done_time, location, participants[], attendees[], conference_meeting_client/url/id, public_description, priority, outcome, note, custom_fields.
- Activity types: V1 /activityTypes (list, add, update, bulk delete); fields: id, name, icon_key, color, order_nr, key_string, active_flag, is_custom_flag, add_time, update_time. Scope activities:*.
- Notes: separate object "notes", V1 only: GET/POST /notes, GET/PUT/DELETE /notes/{id}, comments under /notes/{id}/comments. Fields: id, content, add_time, update_time, user_id, last_update_user_id, deal_id, person_id, org_id, lead_id, project_id, task_id, pinned_to_*_flag, active_flag, plus embedded deal, person, organization, user. Scopes: deals:read/full, contacts:read/full (POST needs deals:full or contacts:full).
- Emails: V1 /mailbox/mailThreads and mail messages by deal/person/org (scope mail:*); not read in detail. Call logs: V1 /callLogs (not read in detail).
  g. Products and deal line items
- Products (V2): GET/POST /products, GET/PATCH/DELETE /products/{id}, /search, duplicate, variations (GET/POST /products/{id}/variations, PATCH/DELETE), images, followers. Fields: id, name, code, unit, tax, is_deleted, is_linkable, visible_to, owner_id, add_time, update_time, description, category, custom_fields, billing_frequency, billing_frequency_cycles, prices[] {price, cost, currency, direct_cost, notes}. Price books: NOT STATED IN DOCS (no price book object found; multi-currency prices live in prices[]).
- Deal products (line items, V2): GET/POST /deals/{id}/products, PATCH/DELETE /deals/{id}/products/{product_attachment_id}, DELETE many, POST /deals/{id}/products/bulk, GET /deals/products?deal_ids. Fields: id, deal_id, product_id, product_variation_id, name, order_nr, item_price, quantity, discount, discount_type (percentage or amount), tax, tax_method, sum, currency, comments, is_enabled, billing_frequency, billing_frequency_cycles, billing_start_date, custom_fields.
  h. Associations
- Single lookups on the child: person.org_id (one organization per person), deal.person_id and deal.org_id (one each), activity.deal_id/lead_id/person_id/org_id/project_id, note.deal_id/person_id/org_id/lead_id. Many to many: deal participants (V1 /deals/{id}/participants add, list, delete; deal participantsChangelog), activity participants[] and attendees[], followers per entity, deal products. Person lists by org and deal via filters org_id and deal_id (V2). Org to org via /organizationRelationships. A person with several organizations: NOT STATED IN DOCS (field is single org_id).
- Merge (V1): PUT /persons/{id}/merge, /organizations/{id}/merge, /deals/{id}/merge, body merge_with_id ("The ID of the person that will not be overwritten. This person's data will be prioritized in case of conflict"); cost 40. Webhook merged_to_id and merged_from_id mark merge events. Merge of leads or activities: NOT STATED IN DOCS.
  i. Files
- V1 /files: GET all (cost 20), POST (multipart add), POST /files/remote, /files/remoteLink, GET/PUT/DELETE /files/{id}, GET /files/{id}/download. Fields: id, user_id, deal_id, person_id, org_id, product_id, activity_id, lead_id, project_id, add_time, update_time, file_name, file_size, active_flag, inline_flag, remote_location, remote_id, cid, mail_message_id, url, name, description. Also per-entity file lists (/deals/{id}/files etc.). Max file size: NOT STATED IN DOCS (not read).

## 12. Known gaps and quirks

- v1 deal, person, organization, activity, product, pipeline, stage endpoints are out of support since Aug 1st 2026 (section 1). Leads, notes, activity types, users, files, merge, participants, flow, mail are still v1 only; the V2 spec has lead search and conversion only.
- v2 removes: related-object embedding, field selectors, `active_flag`, many derived fields (see 11e), string-to-number coercion; PUT becomes PATCH; booleans only true or false.
- Leads cannot have their own custom fields; they reuse deal fields.
- Persons contact-sync fields (im, postal_address, notes, birthday, job_title) exist only when contact sync is set up, else 403 on write.
- Deleting is soft with 30 days; the docs state the object is "permanently deleted" afterwards.
- Budget reset at server midnight, not customer midnight. Burst limits are per token, so OAuth tokens get more headroom than API tokens (4x at the same plan).
- Webhook subscription is lost without notice when banned for 30 minutes ("event message is lost"), and removed after 3 consecutive days without a successful delivery.
- Token strings can be long (store 768+ characters).
- Channels API v1 deprecated (breaking-change post "deprecation of channels api", not read).

## 13. Official SDKs

- Node.js: https://github.com/pipedrive/client-nodejs , npm "pipedrive" version 37.0.0 (CHANGELOG 2026-11-25; npm modified 2026-11-25), license MIT (GH LICENSE; GitHub API spdx MIT), not archived, last push 2026-12-10. Written in TypeScript (src/versions/v1, src/versions/v2; imports "pipedrive/v1" and "pipedrive/v2"). Supports API token (apiKey) and OAuth (README). Generated with OpenAPI generator.
- Other official: client-php (https://github.com/pipedrive/client-php, named in RD core-api-concepts-about-pipedrive-api). Other languages (Python, Ruby, .NET) listed there are community built. Official Python or other SDKs: NOT READ (time).

## 14. Sources

- https://pipedrive.readme.io/llms.txt
- https://pipedrive.readme.io/docs/core-api-concepts-rate-limiting.md
- https://pipedrive.readme.io/docs/core-api-concepts-pagination.md
- https://pipedrive.readme.io/docs/core-api-concepts-authentication.md
- https://pipedrive.readme.io/docs/core-api-concepts-about-pipedrive-api.md
- https://pipedrive.readme.io/docs/core-api-concepts-custom-fields.md
- https://pipedrive.readme.io/docs/core-api-concepts-http-status-codes.md
- https://pipedrive.readme.io/docs/core-api-concepts-requests.md (fetched, not read in detail)
- https://pipedrive.readme.io/docs/marketplace-oauth-authorization.md
- https://pipedrive.readme.io/docs/marketplace-oauth-api.md
- https://pipedrive.readme.io/docs/marketplace-scopes-and-permissions-explanations.md
- https://pipedrive.readme.io/docs/marketplace-app-approval-process.md
- https://pipedrive.readme.io/docs/marketplace-registering-a-private-app.md
- https://pipedrive.readme.io/docs/marketplace-getting-user-data.md (fetched, not read in detail)
- https://pipedrive.readme.io/docs/how-to-get-the-company-domain.md
- https://pipedrive.readme.io/docs/how-to-find-the-api-token.md (fetched, not read in detail)
- https://pipedrive.readme.io/docs/developer-sandbox-account.md
- https://pipedrive.readme.io/docs/pipedrive-api-v2.md
- https://pipedrive.readme.io/docs/pipedrive-api-v2-migration-guide.md
- https://pipedrive.readme.io/docs/guide-for-webhooks-v2.md
- https://pipedrive.readme.io/docs/webhooks-v2-migration-guide.md (grepped only)
- https://pipedrive.readme.io/docs/webhooks-for-apps.md (grepped only)
- https://pipedrive.readme.io/docs/guide-for-optimizing-api-usage.md
- https://developers.pipedrive.com/docs/api/v1/openapi.yaml
- https://developers.pipedrive.com/docs/api/v2/openapi.yaml
- https://developers.pipedrive.com/changelog
- https://developers.pipedrive.com/changelog/post/deprecated-apiv1-endpoints-become-out-of-support
- https://raw.githubusercontent.com/pipedrive/client-nodejs/master/package.json , README.md , LICENSE , CHANGELOG.md
- https://api.github.com/repos/pipedrive/client-nodejs (and /git/trees, /releases/latest; the latest release tag shown there is v17.5.3 from 2022, stale, so npm and CHANGELOG were used for the current version)
- https://registry.npmjs.org/pipedrive
- Not found (HTTP 404): pipedrive.readme.io/docs/core-api-concepts-webhooks.md, /docs/api-v2-migration-guide.md, /docs/marketplace-app-review-process.md; https://api.pipedrive.com/api/v1/openapi.yaml returned 401.
