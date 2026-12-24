# Zoho CRM API: facts from official sources

Fact gathering only. Retrieved 2026-12-13.
Source abbreviations: D8 = https://www.zoho.com/crm/developer/docs/api/v8/ (page names appended, e.g. D8 get-records.html); GH-TS = https://github.com/zoho/zohocrm-typescript-sdk-8.0; GH-NODE = https://github.com/zoho/zohocrm-nodejs-sdk-8.0. All pages were fetched with plain curl (server-rendered); Playwright was not needed.

## 1. Product and API identity

- Product: Zoho CRM. Editions named in limits table: Free, Standard/Starter, Professional, Enterprise/Zoho One, Ultimate/CRM Plus (D8 api-limits.html).
- API: Zoho CRM REST API, version 8 ("V8 APIs"). Landing page lists: Metadata APIs, Core APIs, Composite API ("up to five API calls in a single request"), Bulk APIs, Notification APIs, Query APIs (SELECT, SQL syntax) (D8 index). A v9 docs URL returned HTTP 403 to curl (https://www.zoho.com/crm/developer/docs/api/v9/); whether v9 exists: NOT READ (403).
- URL pattern: `{api-domain}/crm/{version}/{module_api_name}` e.g. `https://www.zohoapis.com/crm/v8/Leads` (D8 get-records.html). Bulk uses `{api-domain}/crm/bulk/{version}/read` (D8 bulk-read/create-job.html). Docs examples in multi-dc.html still show `/crm/v7/Leads` (page not updated to v8).
- Production host: `api_domain` returned with token, US example `https://www.zohoapis.com`. Sandbox: "sandbox.zohoapis.{domain}. Example: https://sandbox.zohoapis.eu". Developer environment: "developer.zohoapis.{domain}. Example: https://developer.zohoapis.au" (D8 access-refresh.html).
- Style: REST, JSON. Auth header `Authorization: Zoho-oauthtoken {access_token}` (D8 access-refresh.html).
- Version pinning: the version is a path segment (`v8`). Pinning policy and deprecation timeline: NOT STATED IN DOCS (checked index, api-limits, status-codes).

## 2. Developer access

- Developer Console (https://api-console.zoho.com) is where clients are registered: "Go to Zoho Developer Console and click on GET STARTED" (D8 register-client.html).
- Free edition has API access with 5000 credits per 24 h (D8 api-limits.html). Trial editions have the same limits as the paid equivalent (same page).
- Sandbox and Developer environments exist as separate organizations; tokens are per organization per environment (D8 auth-request.html).
- Free developer account / developer edition sign-up, marketplace listing or security review required for use by other companies' customers, fees for API access: NOT STATED IN DOCS (checked register-client.html, api-limits.html, index). Extra credits: "billed monthly as a pay-as-you-go model" (D8 api-limits.html).

## 3. Authentication

- Method: OAuth 2.0 authorization code grant ("The Zoho CRM APIs use the authorization code grant type") (D8 auth-request.html). Also a client credentials flow (D8 client-credentials.html) and self-client code flow. PKCE: NOT STATED IN DOCS (checked auth-request.html, access-refresh.html, oauth-overview.html, register-client.html).
- Client types (D8 register-client.html): Client-based (JavaScript), Server-based (web), Mobile-based, Non-browser Mobile (Device), Self Client. Self Client: "does not have a redirect URL or a web UI, operating solely in the backend", used when "the application and Zoho services are managed by the same person". Server-based: "intended for use by multiple Zoho accounts", needs backend and web UI, user is redirected to Zoho to grant.
- Authorize URL (US): `https://accounts.zoho.com/oauth/v2/auth?scope={scopes}&client_id={id}&response_type=code&access_type={offline|online}&redirect_uri={uri}` (D8 auth-request.html). access_type=offline is needed to get a refresh token.
- Redirect back carries: `code={grant_token}&location={dc}&accounts-server={accounts_URL}` (D8 auth-request.html, multi-dc.html). Error: `error=access_denied`.
- Token URL: `POST {accounts_URL}/oauth/v2/token`, form body: grant_type=authorization_code, client_id, client_secret, redirect_uri, code. Response: access_token, refresh_token, api_domain, token_type "Bearer", expires_in 3600 (D8 access-refresh.html).
- Refresh: same token endpoint with refresh token. The exact parameter list for grant_type=refresh_token is not on access-refresh.html: NOT READ (page checked has no refresh request example; SDK source not read).
- Self client code flow: in Developer Console, Generate Code tab, enter scopes, choose a time duration, description; pick portal, environment, organization; copy grant token. "Generating the organization-specific grant token is a one-time process" (D8 auth-request.html).
- Client credentials flow (D8 client-credentials.html): `{accounts-url}/oauth/v2/token?client_id=&client_secret=&grant_type=client_credentials&scope=&soid=ZohoCRM.{zsoid}`. All of client_id, client_secret, grant_type, scope, soid mandatory. "the response does not contain a refresh token"; call the endpoint again when expired. Page says it suits "one-time data migration or testing" and "We recommend using self client or server-based authorization for integration purposes."
- Scopes format `service_name.scope_name.operation_type`, operations ALL, CREATE, READ, UPDATE, DELETE (D8 scopes.html). Relevant scopes: ZohoCRM.modules.ALL, ZohoCRM.modules.{leads|accounts|contacts|deals|tasks|events|calls|notes|products|...}.{READ|CREATE|UPDATE|DELETE}, ZohoCRM.users.ALL (users.READ), ZohoCRM.org.ALL, ZohoCRM.settings.ALL (and settings.fields, layouts, modules, ...), ZohoCRM.settings.pipeline.READ (D8 get-pipelines.html), ZohoCRM.bulk.ALL/READ/CREATE, ZohoCRM.notifications.READ/CREATE/UPDATE/DELETE, ZohoCRM.coql.READ. Search needs also ZohoSearch.securesearch.READ (D8 search-records.html). Notes and attachments need ZohoCRM.modules.notes.* / ZohoCRM.modules.attachments.* in addition to the parent module scope (D8 get-notes.html, upload-attachment.html). Multiple scopes comma separated.
- Token lifetimes (D8 token-validity.html): grant token "one-time use token and valid for three minutes, by default" (self-client can extend); other pages say "two minutes" (auth-request.html) and "one minute" (access-refresh.html): the docs disagree. Max 10 grant tokens per 10 minutes per client ID. Access token valid one hour; max 15 active access tokens per refresh token (16th invalidates the oldest); max 10 access tokens from one refresh token per 10 minutes, then error `{"error_description":"You have made too many requests continuously...","error":"Access Denied","status":"failure"}`. Refresh token: "do not expire until a user revokes them"; "A maximum of 20 refresh tokens can be stored per user. When you generate the 21st refresh token, the first created refresh token gets invalidated." Refresh token rotation on refresh: NOT STATED IN DOCS (token-validity.html, access-refresh.html).
- Revoke: `POST {Accounts_URL}/oauth/v2/token/revoke?token={refresh_token}` (D8 revoke-tokens.html). Applies to one organization only.
- Per-region host: token response `api_domain` and redirect `accounts-server`/`location` tell which hosts to use (see section 12 for DC list). Errors: invalid_client (wrong id/secret or DC mismatch), invalid_code (expired or reused grant token), invalid_redirect_uri (D8 access-refresh.html).

## 4. Tenancy

- A grant token, and the access and refresh tokens from it, are organization-specific and environment-specific (Production, Sandbox, Developer): "you cannot use tokens generated for an organization in one environment to make API calls to the organization in another" (D8 access-refresh.html, auth-request.html). If the user has several organizations the consent screen asks which one; with exactly one it is chosen automatically. Self client always shows the list.
- One token reaches one organization. Revoking a refresh token affects only that organization (D8 revoke-tokens.html).
- Org identifier: zsoid (org/portal id), shown in the CRM UI under the profile picture; used as `soid=ZohoCRM.{zsoid}` in client credentials (D8 client-credentials.html). A documented API to read the org id after OAuth: ZohoCRM.org scope exists (D8 scopes.html) but the org endpoint page was NOT READ.
- Multi-DC: each DC holds only the data of users registered there (D8 multi-dc.html).

## 5. Rate limits and concurrency (D8 api-limits.html)

- Credit system, rolling 24 hour window "from the start of the call". Default cost 1 credit per call.
- Daily credits and maximums by edition: Free 5000 (max 5000); Standard/Starter 50,000 + users x 250 + add-ons (max 100,000); Professional 50,000 + users x 500 (max 3,000,000); Enterprise/Zoho One 50,000 + users x 1000 (max 5,000,000); Ultimate/CRM Plus 50,000 + users x 2000 (max Unlimited).
- Concurrency per org per app: Free 5, Standard/Starter 10, Professional 15, Enterprise/Zoho One 20, Ultimate/CRM Plus 25. "there are no time-based API call restrictions" (no per second limit).
- Sub-concurrency 10 for all editions on: Get Records with cvid or sort_by, Convert Lead, Insert/Update/Upsert when record count > 10, Send Mail, Search from a function, Query (COQL) API, Composite API.
- Credit costs: COQL LIMIT 1-200 = 1, 201-1000 = 2, 1001-2000 = 3; Insert/Update/Upsert 1 per 10 records (max 100 records per call so max 10); Convert Lead 5; Mass Convert Leads 200; Get IDs of deleted records 2; Get records with cvid 3; Composite request 1; Merge Records 50; Mass Change Owner 50; Bulk Read initialize 50; Bulk Write initialize 500; Record count in a module 50; Mass delete by ids 1 per 100; Send Mail 20; Create custom field 10 per field; Create custom module 500; Get users/roles/profiles/modules/field metadata 1.
- Header `X-API-CREDITS-REMAINING` appears once usage reaches 50% of the daily limit.
- Exceeded: HTTP 429 "Number of API requests for the 24 hour period is exceeded or the concurrency limit of the user for the app is exceeded" (D8 status-codes.html); sub-concurrency error code is TOO_MANY_REQUESTS (api-limits.html). A Retry-After header: NOT STATED IN DOCS (api-limits.html, status-codes.html).
- Deluge integration tasks also consume credits and have the same concurrency per edition.
- Super admin can buy credits from the API Dashboard.

## 6. Pagination, filtering, search, incremental sync

- List records: `GET /{module}`; params fields (mandatory, max 50 API names), page (default 1), per_page (default and max 200), sort_by (id, Created_Time, Modified_Time), sort_order (asc/desc), cvid, ids, converted (false/true/both), territory_id, include_child (D8 get-records.html).
- Beyond 2000 records: use page_token from `info.next_page_token` of the first call; "you can navigate and fetch up to 100,000 records"; `page_token_expiry` gives expiry; token is user-specific (D8 get-records.html). `page` and `page_token` cannot be combined; `cvid` cannot be combined with `sort_by`.
- Incremental: `If-Modified-Since: 2019-07-25T15:26:49+05:30` header on GET records (returns records modified after; HTTP 304 if none, D8 status-codes.html). Also sort_by=Modified_Time, or COQL on Modified_Time.
- Deleted records: `GET /{module}/deleted?type=all|recycle|permanent`, page, per_page max 200, supports If-Modified-Since. Response fields: id, display_name, type, deleted_by, created_by, deleted_time. Recycle-bin deletions retrievable 60 days, permanent 120 days (D8 get-deleted-records.html). Cost 2 credits.
- Search API: `GET /{module}/search` with criteria, email, phone, or word. criteria format `((Field:operator:value) and/or (...))`, max 10 criteria. Operators: equals, starts_with, in, not_equal, greater_equal, greater_than, less_equal, less_than, between. Quirk: "equals" behaves like contains for text. Supports modules incl. users and notes (D8 search-records.html). Max results per page for search: NOT READ (not seen in first 6500 chars).
- COQL: `POST /coql` with `{"select_query": "select ... from Leads where ... limit 0, 200"}`. Up to 500 fields in SELECT, 25 criteria in WHERE, LIMIT default 200 max 2000, OFFSET paging, up to 100,000 records via offset then continue with `id > last_id` criteria; supports joins via lookup fields, GROUP BY, aggregates SUM/AVG/COUNT/MIN/MAX, aliases (D8 COQL-Overview.html). Response `info.count`, `info.more_records`. Endpoint path is shown in D8 Get-Records-through-COQL-Query.html (not re-quoted here: NOT READ in detail).
- Bulk Read: `POST {api-domain}/crm/bulk/v8/read` with `query.module.api_name`, optional callback url; CSV (ICS for Events); over 200,000 records use page_token; 50 credits (D8 bulk-read/create-job.html, api-limits.html). Bulk Write exists (D8 bulk-write/overview.html), details NOT READ.
- Other: Related records `GET /{module}/{id}/{related_list_api_name}` (page/per_page max 200, same page_token rule) (D8 get-related-records.html).

## 7. Webhooks and change events (D8 notifications/overview.html, notifications/enable.html)

- Name: Notification APIs. Enable: `POST /actions/watch` with `watch` array: channel_id (mandatory), events (e.g. "Leads.create", "Deals.edit", "Contacts.delete", "users.all"; operations create, edit, delete, all), notify_url (mandatory, POST), token (max 50 chars, echoed back), channel_expiry (max one week; default one hour if omitted or longer), return_affected_field_values, notification_condition (field_selection, max 10 fields), notify_on_related_action (default true). Scope ZohoCRM.notifications.CREATE.
- Modules: Leads, Accounts, Contacts, Deals, Campaigns, Tasks, Cases, Meetings, Calls, Solutions, Products, Vendors, Price Books, Quotes, Sales Orders, Purchase Orders, Invoices, Appointments, Services, Custom, subform modules.
- Payload (thin): `server_time`, `query_params`, `module`, `resource_uri`, `ids` (record ids), `affected_fields`, `operation` (e.g. "insert"), `channel_id`, `token`. Record data not included; fetch by id.
- Verification: only the echoed `token` value; no HMAC signature documented. Retry/delivery rules: NOT STATED IN DOCS (checked notifications/overview.html, notifications/enable.html). Renewal needed: channels expire (max one week).
- Other endpoints: get details, update details, update specific, disable, disable specific (pages listed in D8 index; bodies NOT READ).

## 8. Errors

- Record-level response shape: `{"data":[{"code":"SUCCESS","details":{...},"message":"...","status":"success"}]}`; errors use `code`, `details`, `message`, `status:"error"` per record; partial success returns HTTP 207 in input order (D8 insert-records.html).
- HTTP: 200, 201, 202, 204 (no content), 207, 304, 400 (INVALID_DATA etc.), 401, 403, 404, 405, 413, 415, 429, 500 (D8 status-codes.html).
- Codes seen: DUPLICATE_DATA 400; ID_ALREADY_CONVERTED 400; RECORD_LOCKED 400; NOT_APPROVED 400; INVALID_DATA 400; MANDATORY_NOT_FOUND 400; INVALID_MODULE 400; INVALID_URL_PATTERN 404; OAUTH_SCOPE_MISMATCH 401; NO_PERMISSION 403; AUTHORIZATION_FAILED 400; INVALID_OAUTHTOKEN (D8 token-validity.html); INTERNAL_ERROR 500; TOO_MANY_REQUESTS; REQUIRED_PARAM_MISSING 400. Conflict on stale update: see section 9.

## 9. Data conventions

- Ids: numeric strings (example "3652397000009851001") (D8 get-records.html). Lookups are objects `{"name":..., "id":...}` or null.
- Datetime: ISO 8601 `yyyy-MM-ddTHH:mm:ss+05:30` in the current user's time zone; date `yyyy-MM-dd` (D8 insert-records.html). Users have a time_zone key.
- Money: Currency type is a double; up to 16 digits before the decimal point, up to 9 after (limits may vary per field setting) (D8 insert-records.html). Multi-currency handling in records (Exchange_Rate, Currency field, currencies API): NOT READ (pages get-currencies.html and currencies.html returned 404). Bulk read note: "In multi-currency enabled accounts, only the home currency value is supported" (D8 bulk-read/create-job.html). Record response carries `$currency_symbol` (D8 search-records.html sample).
- Field limits: single line 255 chars; multi line small 2000, large 32000; phone 30; integer 9 digits; percent 5 digits (D8 insert-records.html).
- Optimistic concurrency: `If-Unmodified-Since` header on update and upsert (D8 update-records.html, upsert-records.html). The error returned when it fails: NOT STATED IN DOCS (pages read show only the header). No ETag documented.
- Batch size: max 100 records per insert, update, upsert, delete call (D8 insert-records.html, update-records.html, delete-records.html).
- Upsert: `POST /{module}/upsert`, body `data`, optional `duplicate_check_fields` array (order of checks), `$append_values`, `trigger` ([] to skip workflows), `apply_feature_execution`, `skip_feature_execution`. Default duplicate check fields: Leads Email; Accounts Account_Name; Contacts Email; Deals Deal_Name; Campaigns Campaign_Name; Cases Subject; Solutions Solution_Title; Products Product_Name; Vendors Vendor_Name; Price Books Price_Book_Name; Quotes/Sales Orders/Purchase Orders/Invoices Subject; custom modules Name. Plus user fields marked "Do not allow duplicate values" (D8 upsert-records.html). Upsert by an arbitrary external id: only if that field is marked unique; there is no separate external-id parameter documented. Upsert supported for Tasks/Events/Calls: not listed in supported modules (list excludes Tasks, Events, Calls).
- Insert also checks duplicates per call on unique fields (D8 insert-records.html).
- Record locking: `POST /{module}/{id}/Locking_Information__s` with `Locked_Reason__s` (modules leads, accounts, contacts, deals, tasks, cases, solutions, vendors, pricebooks, quotes, salesorders, purchaseorders, invoices, user-created custom). Locked records give RECORD_LOCKED on edits and conversion; records show `$locked_for_me` (D8 lock-records.html).
- Workflow control: `trigger` array on writes (workflow, approval, blueprint, pathfinder, orchestration).

## 10. Metadata and custom fields

- Modules: `GET /settings/modules` (scope ZohoCRM.settings.modules.READ); returns api_name, id, creatable, deletable, convertable, generated_type (e.g. subform), etc. (D8 modules-api.html). Single module: module-meta.html. Events module: api_name "Events", label "Meetings".
- Fields: `GET /settings/fields?module={api_name}` (D8 field-meta.html): per field api_name, data_type, json_type, pick_list_values (display_value, actual_value, id, type used/unused, colour_code), unique, system_mandatory, auto_number, rollup_summary, formula, lookup, decimal_place, history_tracking_enabled, "external", read_only flags. data_type values seen: text, picklist, datetime, integer, website, ownerlookup, lookup, multiselectpicklist, bigint, currency, decimal, percent, boolean, formula, autonumber, imageupload, multiselectlookup, multiuserlookup, multireminder. Cost 1 credit.
- Layouts: `GET /settings/layouts?module=` (D8 layouts-meta.html); when pipelines are enabled the Deals layout has a "Pipeline" field and stage picklist values in `maps`. Custom views: custom-view-meta.html. Related lists meta exists (href gives endpoint).
- Custom fields: create/update/delete APIs, 10 credits each (D8 create-custom-field.html). Custom module create: 500 credits, API names must start with a letter and use letters, digits, underscores (D8 modules-api.html).
- Custom fields appear in records by api_name as ordinary keys (e.g. "Foreign_Languages" multi-select as array) (D8 upsert-records.html sample). System fields carry suffix `__s` (Record_Status__s, Converted__s, Locked__s, Locking_Information__s).

## 11. Objects

### a. Users and owners (and teams)

- Users: `GET /users`, `GET /users/{id}` (scope ZohoCRM.users.READ). Params type (AllUsers, ActiveUsers, DeactiveUsers, ConfirmedUsers, NotConfirmedUsers, DeletedUsers, ActiveConfirmedUsers, AdminUsers, ActiveConfirmedAdmins, CurrentUser), page, per_page max 200, ids (up to 100). Keys: id, first_name, last_name, full_name, email, role {name,id}, profile {name,id}, Reporting_To, time_zone, locale, Currency, status, created_time, Modified_Time, zuid (D8 get-users.html). Create/update/delete users: pages exist, NOT READ. Roles: get-roles.html; profiles: get-profiles.html. Owner on a record is an object `{name,id,email}`. Territories exist for Deals, Contacts, Accounts (D8 get-records.html). Teams: "Team Space" access_type team_based mentioned (modules-api.html); no teams API read.

### b. Companies: Accounts

- Module `Accounts`. Endpoints: GET/POST/PUT/DELETE `/Accounts`, upsert, search, merge (`POST /Accounts/{id}/actions/merge`, up to three records, 50 credits), deleted. Mandatory: Account_Name. Key fields: Account_Name, Owner, Parent_Account (lookup), Website, Industry, Annual_Revenue, Created_Time, Modified_Time (names from COQL example `Account_Name.Parent_Account.Account_Name`, D8 COQL-Overview.html). Full field list: NOT READ (use field-meta).

### c. Contacts

- Module `Contacts`. Same operations as Accounts. Mandatory: Last_Name. Fields: First_Name, Last_Name, Email (unique default), Account_Name (lookup to Accounts), Owner, Phone, Mobile, Created_Time, Modified_Time. `full_name` read-only (D8 get-records.html). Contact roles for deals: `GET /Contacts/roles` returns id, name, sequence_number (D8 get-contact-roles.html).

### d. Leads and conversion

- Separate module `Leads`. Mandatory: Last_Name. Fields seen: Last_Name, First_Name, Email, Company, Lead_Status, Lead_Source, Owner, Converted__s, Converted_Date_Time, Converted_Account, Record_Status__s. List filter `converted=false|true|both`.
- Convert: `POST /Leads/{id}/actions/convert`, scope ZohoCRM.modules.leads.CREATE or modules.ALL, 5 credits. Body `data[0]`: overwrite, notify_lead_owner, notify_new_entity_owner, move_attachments_to {api_name}, Accounts {id}, Contacts {id}, assign_to {id}, Deals {Deal_Name, Closing_Date, Pipeline, Stage, Amount, Contact_Role}, carry_over_tags. Deal mandatory: Deal_Name, Closing_Date, Pipeline, Stage. Response `details` holds `Contacts`, `Deals`, `Accounts` each {name,id}. Matching: with no unique fields, Lead email vs Contacts email, Company vs Account name, lead name vs Contact name. Errors: DUPLICATE_DATA, ID_ALREADY_CONVERTED, RECORD_LOCKED, NOT_APPROVED. Matching helper "Lead Conversion Options API" exists; its URL NOT READ. Mass convert exists (200 credits) (D8 convert-lead.html, mass-convert-lead.html).

### e. Deals, pipelines, stages

- Module `Deals` (merge docs say "Potentials" for legacy). Mandatory: Deal_Name, Stage, Pipeline (when pipelines enabled). Fields: Amount, Closing_Date, Account_Name, Contact_Name, Owner, Stage, Pipeline, Created_Time, Modified_Time, forecast_category.
- Pipelines: `GET /settings/pipeline?layout_id={id}` (layout_id mandatory) and `/settings/pipeline/{id}`; scope ZohoCRM.settings.pipeline.READ. Response `pipeline[]`: id, display_value, actual_value, default, `maps[]` of stages: id, display_value, actual_value, sequence_number, forecast_category {name,id} (Pipeline, Closed, Omitted), forecast_type ("Open", "Closed Won", "Closed Lost"). Example stages: Qualification, Needs Analysis, Value Proposition, Id. Decision Makers, Proposal/Price Quote, Negotiation/Review, Closed Won, Closed Lost, Closed Lost to Competition (D8 get-pipelines.html). No 204 body when no pipeline in layout.
- Stage probability: the Probability field and per-stage probability value: NOT STATED IN DOCS (grep of get-pipelines.html, field-meta.html, layouts-meta.html found no "probability").
- Currency per deal: NOT READ.

### f. Activities

- Separate modules: Tasks (`Tasks`, mandatory Subject), Meetings (api_name `Events`, mandatory Event_Title, Start_DateTime, End_DateTime, Remind_At), Calls (`Calls`, mandatory Subject, Call_Type, Call_Start_Time, Call_Duration; inbound/outbound duration cannot be zero), Notes (`Notes`, admin-only for GET /Notes), Emails (related list, Send Mail API 20 credits; read-only details NOT READ). Activities also listed as a module for delete/deleted (D8 delete-records.html, get-deleted-records.html).
- Linking: Tasks/Events use `What_Id` and `Who_Id` style lookups: NOT READ (field names not confirmed from docs read). Notes link via `Parent_Id` {module api_name and id}; create under `POST /{module}/{id}/Notes` or `POST /Notes`; `GET /{module}/{id}/Notes` (D8 get-notes.html). Upsert is not supported for Tasks, Events, Calls (D8 upsert-records.html module list).

### g. Products, price books, line items

- Modules `Products` (mandatory Product_Name), `Price_Books` (mandatory Price_Book_Name, Pricing_Details array from_range/to_range/discount), Vendors, Quotes (mandatory Subject, Quoted_Items), Sales Orders (Ordered_Items), Purchase Orders (Purchased_Items), Invoices (Invoiced_Items) (D8 insert-records.html, get-records.html). Line items are a subform ("line item subform") returned only when a single record is fetched. Deal line items: Deals have no line-item subform in the pages read; products relate to Deals via the "Products" related list: NOT READ.

### h. Associations

- Account-Contact: single lookup `Account_Name` on Contacts. Deal-Account: lookup `Account_Name` on Deals. Deal-Contact: many to many via the Contact Roles related list (D8 get-contact-roles.html: "When multiple contacts are associated with a deal/opportunity, the contacts' details are stored in the Contact Roles related list"). Multi-select lookup and linking (MxN) modules exist; values only returned when fetching a single record; `$has_more` flags (D8 get-records.html, modules-api.html). Contacts to several Accounts: NOT READ.
- Related list endpoints: `GET /{module}/{id}/{related_list_api_name}`; update related records pages exist (not read).

### i. Files and attachments

- Upload: `POST /{module}/{record_id}/Attachments` multipart form field `file` (or `attachmentUrl` for a link, optional `title`), one file or link per call; HTTP 413 and 415 for size and type (D8 upload-attachment.html, status-codes.html). Max file size value: NOT STATED IN DOCS in text read. Download and delete attachment pages exist, not read. File Upload and Image Upload fields create separate modules (D8 modules-api.html).

## 12. Known gaps and quirks

- Data centers, accounts server and default API domain (D8 multi-dc.html, access-refresh.html lists SA and CA too): US accounts.zoho.com; AU accounts.zoho.com.au; EU accounts.zoho.eu; IN accounts.zoho.in; CN accounts.zoho.com.cn; JP accounts.zoho.jp; SA accounts.zoho.sa; CA accounts.zohocloud.ca. Examples of API domains: EU https://www.zohoapis.eu, CN https://www.zohoapis.com.cn, US https://www.zohoapis.com. The full api_domain value for each other DC: NOT STATED IN DOCS on pages read (use the `api_domain` returned with the token). Docs say authorization for EU, AU, IN must start at accounts.zoho.com and redirects; CN must use accounts.zoho.com.cn.
- Multi-DC for a web client is enabled in the console SETTINGS tab; the client ID is the same, client secret differs per DC (D8 multi-dc.html). Tokens must be generated at the same DC accounts URL that issued the grant, else invalid_client.
- Grant token validity stated three ways (1, 2, 3 minutes).
- Search "equals" acts like contains; punctuation-similar values may match (D8 search-records.html).
- Rich text fields truncated to 500 characters in list responses (get-rich-text-fields.html needed) (D8 get-records.html).
- Get Records `fields` param mandatory and max 50 names; page limit 2000 without page_token.
- GET Notes only for admins; Notes need extra scope.
- Deals "forecast_category" became a JSON object in newer versions (D8 layouts-meta.html).
- HIPAA setting "Restrict Data access through API" nulls sensitive values (D8 get-records.html).
- Credits are also consumed by Deluge integration tasks.

## 12a. Answers found on 2026-12-23

Read from the pages named; D8 as above. None of these has been tried against an account yet.

- Organization: `GET /org`, scope ZohoCRM.org.READ. Answer `{ "org": [ {...} ] }` with `id`, `company_name`, `type`
  (production, sandbox, bigin, developer), `iso_code` (home currency, such as "USD"; `currency` is a label such as
  "US Dollar - USD"), `mc_status` (true when multi-currency is on), `time_zone`, `zgid`, `domain_name` (D8
  get-org-data.html).
- Refresh: `POST {accounts}/oauth/v2/token` with refresh_token, client_id, client_secret, grant_type=refresh_token. The
  sample answer has access_token, expires_in, api_domain and token_type, and no refresh_token (D8 refresh.html).
- Stale update: `If-Unmodified-Since` that no longer holds gives HTTP 412 with code ALREADY_MODIFIED (D8
  update-records.html).
- Activity links: `Who_Id` (a contact) and `What_Id` (any other record), each `{ name, id }`, with `$se_module` naming
  the module of `What_Id`; `$se_module` is mandatory when `What_Id` is given (D8 insert-records.html).
- `What_Id` of an event is an account, a deal or another module, not a lead; of a task or a call it can be a lead. An
  update of `Participants` replaces every participant it does not name by id; `$send_notification` false sends no
  invitations; an email participant has the address as its `participant` (help.zoho.com, Kaizen #8, #36 and #38, read
  2026-12-23). `Call_Type` cannot be updated, and `Call_Duration` is hh:mm there too (Kaizen #38).
- The values of the `Stage` picklist have `forecast_type` and `probability`, and participants have `Email`, `name` and
  `status` (GH-TS fields/pick_list_value.ts, record/participants.ts).
- COQL: at most 2 criteria per pair of brackets, so three are written `(A and (B and C))`; 25 criteria, 10 fields in ORDER
  BY, 500 in SELECT; times are ISO 8601 in quotes, with any offset. Not selectable: multi-select lookups, image and file
  upload fields, territory fields in criteria, `Participants` of Events, line items. Notes only for administrators. Every
  sample has a WHERE clause; whether it is required is NOT STATED (D8 COQL-Limitations.html,
  Get-Records-through-COQL-Query.html).
- Search answers carry `info.per_page` 200, `page` and `more_records` in the samples (D8 search-records.html).
- API domains shown: `www.zohoapis.com`, `www.zohoapis.eu`, `www.zohoapis.com.cn`, `sandbox.zohoapis.eu`,
  `developer.zohoapis.au` (D8 access-refresh.html, multi-dc.html). The official SDK names all eight: `www.`, `sandbox.` and
  `developer.` in front of `zohoapis.com`, `.eu`, `.in`, `.com.au`, `.jp`, `.com.cn`, `.sa` and `.ca` (GH-TS
  routes/dc/*_data_center.ts). It disagrees with the page on Australia; the SDK is the one that runs, so it is used.
- The client id is the same in every data center; the client secret differs unless the operator chose one secret for all
  (D8 multi-dc.html). So the connector's options need a secret per data center.
- A 429 has one description for the daily budget and for the concurrency limit, and no Retry-After is named (D8
  status-codes.html).
- Standard field names of each module are in GH-TS `core/com/zoho/crm/api/record/field.ts`. It lists `Currency` and
  `Exchange_Rate` on Leads, Accounts and Deals, `Probability` and `Expected_Revenue` on Deals, `Converted_Deal` on Leads,
  `Outgoing_Call_Status` on Calls (the insert page writes `Outbound_Call_Status`; which one the API takes is unsettled),
  and `Employees`, `Billing_Code` and `Shipping_Code` on Accounts.
- A record written a moment ago can be missing from the search endpoint, which then answers 204; "To fetch records without
  any delay, use the Query API" (D8 search-records.html).

## 13. Official SDKs

- TypeScript SDK for API v8: GH-TS; license Apache-2.0; latest release 4.0.0 published 2026-10-15; repository pushed 2026-10-15; not archived (GitHub API metadata). Release 3.0.0 on 2025-12-27.
- Node.js SDK for API v8: GH-NODE; Apache-2.0; last push 2026-11-21; not archived.
- Other SDKs listed in the org (zoho on GitHub): Java, C#, Python, PHP, Ruby, Scala, JavaScript (older versions 2.0, 2.1 per-version repos). Older zcrm-nodejs-sdk last pushed 2025-05-27.
- SDK manages grant and access/refresh tokens and a token store (DB store, file store) per README (GH-TS README). SDK source (field types, enums) was not read: NOT READ (time).

## 14. Sources

- D8 index https://www.zoho.com/crm/developer/docs/api/v8/
- D8 api-limits.html, oauth-overview.html, register-client.html, auth-request.html, access-refresh.html, token-validity.html, client-credentials.html, revoke-tokens.html, scopes.html, multi-dc.html
- D8 get-records.html, search-records.html, COQL-Overview.html, get-deleted-records.html, insert-records.html, update-records.html, upsert-records.html, delete-records.html, merge-records.html, convert-lead.html, lock-records.html
- D8 field-meta.html, layouts-meta.html, modules-api.html, get-pipelines.html, get-users.html, get-contact-roles.html, get-notes.html, upload-attachment.html, get-related-records.html, status-codes.html
- D8 notifications/overview.html, notifications/enable.html, bulk-read/create-job.html
- https://github.com/zoho/zohocrm-typescript-sdk-8.0 (README), https://api.github.com/repos/zoho/zohocrm-typescript-sdk-8.0 and .../releases, https://api.github.com/repos/zoho/zohocrm-nodejs-sdk-8.0, https://api.github.com/orgs/zoho/repos
- https://www.zoho.com/accounts/protocol/oauth.html: NOT READ (time); the v8 OAuth pages were used instead.
- Pages tried and returned 404: D8 pipeline-meta.html, self-client.html, record-locking.html, multi-currency.html, duplicate-check-fields.html, get-currencies.html, currencies.html.
