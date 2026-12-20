# Freshsales (Freshworks CRM / Freshsales Suite) API: facts from official sources

Fact gathering only. Retrieved 2026-12-13.
Source abbreviations: REF = https://developers.freshworks.com/crm/api/ (single-page API reference; saved text in dl-freshsales/api.txt); LIM1 = https://crmsupport.freshworks.com/support/solutions/articles/50000010025-does-freshsales-have-api-request-limits-for-an-account- ; LIM2 = https://crmsupport.freshworks.com/support/solutions/articles/50000010517-api-limits-for-sales-and-support-products-in-freshworks ; WF = https://support.freshsales.io/support/solutions/articles/228432-how-to-configure-workflow- ; DEV = https://developers.freshworks.com/docs/

## 1. Product and API identity

- Product: "Freshsales", described in REF as "an intuitive CRM"; the reference is titled "Freshsales | Refreshingly new CRM & Deal Management Software". Freshworks CRM / Freshsales Suite naming: the REF text uses "Freshworks CRM" and "Freshsales" interchangeably. [REF]
- API style: "Freshsale's APIs belong to the Representational State Transfer (REST) category"; verbs POST create, GET fetch, PUT update, DELETE remove. JSON bodies (Content-Type: application/json). [REF]
- Base URL: `https://<Bundle Alias>/api/<resource_name>`; examples `https://widgetz.myfreshworks.com/crm/sales/api/contacts/144` and `https://widgetz.freshworks.com/crm/sales/api/contacts/144`. Doc's curl samples use `https://domain.myfreshworks.com/crm/sales/api/...`. [REF]
- Older host `<domain>.freshsales.io/api/`: NOT STATED IN DOCS (REF only shows myfreshworks.com / freshworks.com hosts; one sample says `http://domain.myfreshworks.io/api/job_statuses/<job_id>`).
- Sandbox base URL: NOT STATED IN DOCS (REF).
- API version pinning: NOT STATED IN DOCS (no version in URL or header in REF).
- Resource URLs in REF are shortened: "/api/contacts is actually a shorter version of https://domain.myfreshworks.com/crm/sales/api/contacts". [REF]
- Data format: JSON. Blank fields: "Blank fields are made null instead of being omitted." [REF Schema]
- Embedding: `?include=owner` etc. embeds related resources in a side array (e.g. `users`). [REF Embedding]
- Naming gotcha in REF: "Freshsales Classic" is mentioned as excluded from the current API limits. [LIM2]

## 2. Developer access

- Access is by the account's user API key (see 3). REF: "Each user in Freshworks CRM is provided with a unique API key." Users "would only be able to view data that they have access to" (role scopes apply). [REF]
- Free developer or sandbox account: NOT STATED IN DOCS (REF, DEV). LIM1 mentions the Free plan has API access (1000 per hour).
- Editions: LIM1 table has plans Free, Growth, Pro, Enterprise, all with API access (limits differ, see 5). Sign-up page text: "Start your 21-day free trial. No credit card required." [LIM1]
- Marketplace listing or security review for third-party use: NOT STATED IN DOCS for REST API use. DEV (developers.freshworks.com/docs/) covers building Freshworks Marketplace apps (App SDK, "Build for modules / Build for products"); the page text does not mention OAuth (0 matches for "oauth").
- Fees for API: NOT STATED IN DOCS beyond plan limits. Limit increase: "drop an email to support@freshdesk.com" [LIM2].

## 3. Authentication

- Method documented: API key in header. Exact text: `curl -H "Authorization: Token token=sfg999666t673t7t82" -H "Content-Type: application/json" -X GET https://domain.myfreshworks.com/crm/sales/api/contacts/1`. Header format: `Authorization: Token token=<user api key>`. [REF Authentication]
- Where to find: "Click your profile picture and select Profile Settings. Click the API Settings tab. You can find your API key in the field Your API key." Bundle alias is under the key on the same tab. [REF]
- Username/password also mentioned: field-list note says "the agent whose credentials (API key or username/password) are being used"; LIM1: "using their unique API key or their respective email address and password". Exact header for basic auth: NOT STATED IN DOCS. [REF, LIM1]
- OAuth 2.0 (authorize/token URLs, scopes, PKCE, token lifetimes, refresh, revoke) for third-party apps outside the Freshworks marketplace: NOT STATED IN DOCS (REF has no OAuth section; DEV page text has no OAuth mention). Pages checked: REF, DEV. Marketplace app OAuth docs (deeper DEV pages): NOT READ (time).
- Key lifetime / rotation: NOT STATED IN DOCS.
- Error for bad auth: 401 "Indicates that the Authorization header is either missing or incorrect." [REF Errors]

## 4. Tenancy

- One API key belongs to one user in one Freshworks org. "You can have multiple CRM accounts in your Freshworks Org. To specify the CRM account to be used in the API, you need to know the bundle alias of the CRM account." [REF]
- Identifier: bundle alias (the `<name>.myfreshworks.com/crm/sales` part), shown in Profile Settings > API Settings. No endpoint to discover it from a token is documented. Whether one key reaches several accounts: NOT STATED IN DOCS.
- No per-region host stated; region/data-center hosts: NOT STATED IN DOCS (REF).

## 5. Rate limits and concurrency

- REF Errors table: 429 "This status code appears when the user has exceeded the API limit set per hour per account. In Freshsales, this limit is 1000 API requests per hour per account." (older text)
- LIM1 (Freshsales article), table, per account, "irrespective of the number of users":
  - Per hour: Free 1000, Growth 1000, Pro 2000, Enterprise 5000.
  - Per minute: 400 on all four plans.
  - Indicator: "If the limit is reached, your response status code reads 429 (Too many requests)."
- LIM2 (multi-product article), "Contacts, Accounts, and Deals": Free 1000 / Growth 1000 / Pro 2000 / Enterprise 5000 APIs per hour. Marketing Campaigns and Journeys: 2000 APIs/Min. Phone: Growth/Pro/Enterprise 2000 APIs/Min. LIM2 text also: "The limit is calculated as requests per min/hour per account"; "This limit is on an account level for Chat/Conversations only. For other modules, it is at an agent level." (contradicts LIM1 "account level"; both quoted as stated). "The API limits mentioned in this article do not apply to ... Freshsales Classic".
- Rate-limit response headers (remaining, reset, Retry-After): NOT STATED IN DOCS (REF, LIM1, LIM2).
- Concurrency: bulk upsert only: "Maximum of 10 concurrent in-progress Bulk-upsert API calls can be made from an account." [REF]
- Paid limit increase on request via support email (LIM2).

## 6. Pagination, filtering, search, incremental sync

- Pagination: `page` query param, starts at 1, default 25 per page: "https://domain.myfreshworks.com/crm/sales/api/contacts/view/[:view_id]?page=2". [REF Pagination] Max page size and the `per_page` param for view lists: NOT STATED IN DOCS (REF only shows `per_page` for search, tasks conversations links).
- Search/filtered_search/lookup page size: "The number of results displayed is 10 by default. You can change this limit using the 'per_page' parameter. But you can't have more than 100 results displayed." [REF]
- List endpoints are view-based: `GET /api/contacts/filters` lists views (fields: id, name, model_class_name, user_id, is_default, is_public, updated_at; defaults include "Recent Deals", "Lost Deals", "My Territory Deals", "Slipping Away"); then `GET /api/contacts/view/[view_id]`. Same for `/api/sales_accounts/filters` + `/api/sales_accounts/view/[view_id]` and `/api/deals/filters` + `/api/deals/view/[view_id]`. There is no unfiltered list endpoint documented; you list through a view. [REF]
- Sort: params `sort` and `sort_type` (`asc`|`desc`). Contacts: lead_score, created_at, updated_at, open_deals_amount, last_contacted. Deals: amount, expected_close, created_at, updated_at, last_contacted. Accounts: sortable fields listed in REF (not recorded here). [REF]
- Changed-since / updated_at filtering: No `updated_since` param stated. Possible routes: sort by updated_at inside a view; views (e.g. "Recent ..."); filtered_search. Whether filtered_search accepts `updated_at` with a date operator: NOT STATED IN DOCS (REF only shows `contact_email.email` with `is_in`).
- Search `GET /api/search?q=<text>&include=<entities>`: include values user, contact, sales_account, deal, or custom module entity name; returns id, type, name, email, avatar. "If they aren't provided you'd receive an empty array." [REF]
- Filtered search `POST /api/filtered_search/contact` body `{"filter_rule":[{"attribute":"contact_email.email","operator":"is_in","value":"..."}]}`; "find records that are an exact match"; response has `meta.total`. Documented only for contact; other entity paths and the full operator list: NOT STATED IN DOCS. [REF]
- Lookup `GET /api/lookup?q=<q>&f=<field>&entities=contact|sales_account|deal`: exact match only, one field, fields: contact name, email and custom fields of type Text, Number, Dropdown, Radio; sales_account and deal: name and same custom field types. [REF]
- Deleted records: DELETE is documented; "Forget" (`DELETE /api/contacts/[id]/forget`) is a hard delete ("hard delete a contact and all the associated data"). Contacts/accounts/deals restore endpoint and a deleted-records list endpoint: NOT STATED IN DOCS. Restore exists only for Products (`PUT /api/cpq/products/[id]/restore`, `PUT /api/cpq/products/products_bulk_restore` with `selected_ids`) and Documents (`PUT /api/cpq/cpq_documents/[id]/restore`, `.../cpq_documents_bulk_restore`). Records carry `is_deleted` in product/document/some payloads. [REF]
- Bulk APIs: `POST /api/{contacts|sales_accounts|deals}/bulk_upsert` (async, max 100 records per request, 10 concurrent jobs per account, returns `job_status_url`); `POST .../bulk_assign_owner` (`selected_ids[]`, `owner_id`); `POST .../bulk_destroy` (`selected_ids[]`, returns per-id true/false); product bulk update/assign/delete/restore. Job status: `GET /api/job_statuses/[id]` (supports bulk upsert jobs only; status IN_PROGRESS | SUCCESS | FAILED; data.record_status succeeded/failed; detailed_failure_report). [REF]
- Query languages (SQL-like): NOT STATED IN DOCS.

## 7. Webhooks and change events

- REF has no webhook section (checked REF). WF (official help article): Workflows can "send notifications to third-party apps via webhooks"; workflow actions list includes "Trigger webhooks": "Trigger actions for 3rd party applications or even Freshsales actions based on APIs." So outbound webhooks are an action of a workflow (automation), configured by a user in the UI, not a subscription API. [WF]
- Webhook creation via API, payload shape (thin or full), signature verification, retry rules: NOT STATED IN DOCS (REF, WF). Per-field webhook configuration details (request type, URL, headers, encoding, content): NOT READ (time).
- Other change events or polling endpoint: NOT STATED IN DOCS.

## 8. Errors

- Shape: `{"errors": {"code": "<status code>", "message": "<description>"}}`. [REF]
- Codes [REF Errors]: 400 Client or Validation Error (e.g. missing @ in email; "Previously ... 500 for validation errors ... 400 ... only for accounts signed up on or after August 17th, 2018"; older accounts keep 500, deprecation was announced for Dec 31 2018); 401 Authentication Failure; 403 Access Denied ("requires admin level credentials or perhaps the Freshsales portal doesn't have corresponding feature enabled"); 404 Requested Resource not Found (invalid ID or domain or URL); 429 Too many requests; 500 Unexpected Server Error; 301/302 redirect (non-HTTPS endpoint, follow redirects).
- Duplicate / conflict code: no specific code stated. Upsert note: "In case of duplicates, API will error out with a list of entity ids to be merged." Dedicated 409/422: NOT STATED IN DOCS.

## 9. Data conventions

- Id format: numeric (`id` number); large ids appear in field metadata (e.g. 2000001198). [REF]
- Timestamps: "All timestamps are returned in the UTC format, YYYY-MM-DDTHH:MM:SSZ. For example, 2016-02-13T23:27:49Z". Sample payloads however show offsets like `2016-02-10T02:36:06-08:00` and `2016-06-13T17:22:19+05:30`. [REF]
- Date input formats accepted: YYYY-MM-DD; YYYY-MM-DDTHH:MM; ...THH:MMZ; ...THH:MM:SS; ...SSZ; ...SS+-hh:mm; +-hh; +-hhmm. "If the time zone information is not present, it will be assumed to be in UTC." [REF]
- Money: deal `amount` decimal(15,2); `base_currency_amount` decimal(19,4); `currency_id` number. Account `annual_revenue` decimal(18,0). Currencies list: `GET /api/selector/currencies` (id, currency code, other details). Multi-currency conversion rules: NOT STATED IN DOCS beyond base_currency_amount. [REF]
- Optimistic concurrency (ETag, version): NOT STATED IN DOCS.
- Upsert: `POST /api/contacts/upsert`, `/sales_accounts/upsert`, `/deals/upsert` with `{"unique_identifier":{"emails":"..."},"contact":{...}}`; only "id" and unique fields can be the identifier; "email attribute is deprecated ... use emails"; response 200 when updated, 201 when created. Contact `external_id` is marked unique. [REF]
- Duplicate detection: marked-unique fields on contact: id, emails, external_id, mobile_number, twitter (the REF sigma marks). Merge API: NOT STATED IN DOCS (only the duplicate error text above).

## 10. Metadata and custom fields

- Field metadata: `GET /api/settings/contacts/fields`, `/settings/sales_accounts/fields`, `/settings/deals/fields`, `/settings/sales_activities/fields`; `?include=field_group` adds groups. The caller must be authorized to view fields. Each field: id, label, name, type, default, actionable, position, choices, base_model, required. Dropdown choices: id, value, position, choice_type. [REF]
- Deal stage `choice_type` values in sample: 1 = New ("New"), 2 = in progress ("Follow-up", "Under review", "Demo", "Negotiation"), 4 = closed ("Won", "Lost"). Meaning of codes not defined in prose. [REF sample]
- Field types seen in REF samples: text, number, decimal, dropdown, radio, multi_select_dropdown, checkbox, date, date_time, date_time_split, textarea, paragraph, auto_complete (lookup), section. [REF]
- Custom field values: nested under `custom_field` in records, keys with `cf_` prefix, e.g. `"custom_field": {"cf_is_active": true}`. Write the same way. [REF]
- Selector/config endpoints (`GET /api/selector/...`, return id and name): owners, territories, deal_stages, deal_pipelines, deal_pipelines/[id]/deal_stages (id, name, deal_pipeline_id), currencies, deal_reasons, deal_types, lead_sources, industry_types, business_types, campaigns, deal_payment_statuses, deal_products, contact_statuses, lifecycle_stages (with contact statuses), sales_activity_types, sales_activity_outcomes, sales_activity_entity_types, sales_activity_types/[id]/sales_activity_outcomes, designations. [REF Configuration]
- Custom modules (up to 10): `POST api/settings/module_customizations` (singular_name, plural_name, entity_name starting `cm_`, icon, show_in_navigation_menu, status); module delete; fields `POST api/settings/[entity_type]/forms/[form_id]/fields` (text, number, dropdown, radio, lookup, multiselect), `GET api/settings/:entity_type/forms`; records: `api/custom_module/[entity_name]` create, get/update/delete `/[id]`, forget, clone, bulk_destroy; list via view e.g. `/custom_module/cm_loan/view/3?per_page=25`. Lookup field `field_options.lookup_type` can be "lead, contact, account, deal, property, or any custom module's record". [REF]

## 11. Objects

a. Users and owners (and teams)

- Users: no `/users` CRUD endpoint in the REF contents. Read-only: `GET /api/selector/owners` (id, name) and `include=owner` / `include=users` embeds (users array: id, display_name, email, avatar). Search `include=user`. Full user list with roles: NOT STATED IN DOCS.
- Teams/territories: `GET /api/selector/territories`; records hold `territory_id`. Record teams: `POST /api/{contacts|sales_accounts|deals}/[id]/manage_team_members` body `{"team_users":[{"user_id":..,"designation_id":..,"_destroy":true}]}`; designations from `/api/selector/designations`. [REF]
  b. Companies = "Accounts" (`sales_accounts`)
- Endpoints: POST `/api/sales_accounts`; GET `/api/sales_accounts/[id]`; list via `/api/sales_accounts/filters` + `/view/[view_id]`; PUT `/[id]`; upsert, bulk_upsert, clone, DELETE `/[id]`, forget, bulk_destroy, fields. Merge: NOT STATED IN DOCS.
- Fields: id number; name* string; address, city, state, zipcode, country; industry_type_id, business_type_id; number_of_employees number; annual_revenue decimal(18,0); website; phone; owner_id; facebook, twitter, linkedin; territory_id; created_at, updated_at datetime; parent_sales_account_id number. [REF]
  c. Contacts (`contacts`)
- Endpoints: POST `/api/contacts`; GET `/api/contacts/[id]` (`?include=sales_accounts|owner`); list via filters + view; PUT `/[id]`; upsert; bulk_upsert; bulk_assign_owner; clone; DELETE; forget; bulk_destroy; `GET /api/settings/contacts/fields`; `GET /api/contacts/[id]/activities?include=user&limit=3`. Merge: NOT STATED IN DOCS.
- Fields: id; first_name; last_name* (required per sample field metadata); job_title; emails (array of hashes, unique); email (deprecated); work_number; mobile_number (unique); external_id (unique); address, city, state, zipcode, country; sales_accounts (array of hashes with id and is_primary); owner_id; territory_id; lead_source_id; contact_status_id; lifecycle_stage_id; campaign_id; medium; keyword; time_zone; facebook, twitter (unique), linkedin; subscription_status; subscription_types (default ids 1 to 5); lead_score; open_deals_amount; last_contacted, last_contacted_mode; custom_field; created_at; updated_at. Rule: "Either Email/Mobile/Twitter ID is required to create a contact." [REF]
  d. Leads
- No separate lead endpoint in REF (no `/api/leads`, no lead conversion endpoint). Contacts carry `lifecycle_stage_id`, `contact_status_id`, `lead_score`; "Update Primary Account" workflow text refers to "the lead". A `lead` search include appears only in an auto_suggest_url sample (`include=lead,contact,sales_account,deal`) and `lead` as a possible lookup_type. Lead conversion API: NOT STATED IN DOCS. Whether the lead object still exists in Freshsales Suite: NOT STATED IN DOCS (REF); WF still says "lead" in its examples. [REF, WF]
  e. Deals (`deals`)
- Endpoints: POST `/api/deals`; GET `/[id]`; list via `/api/deals/filters` + `/view/[view_id]`; PUT `/[id]`; manage_team_members; upsert; bulk_upsert; clone; DELETE; forget; bulk_destroy; fields `/api/settings/deals/fields`.
- Fields: id; name*; amount* decimal(15,2); currency_id; base_currency_amount decimal(19,4); sales_account_id (mandatory, or create account inline); deal_stage_id; deal_reason_id ("Can be set only if the deal is in 'Lost' stage"); deal_type_id; owner_id; expected_close date; closed_date date; lead_source_id; campaign_id; deal_product_id; deal_payment_status_id; probability number (0 to 100 per text cut off); territory_id; deal_pipeline_id; created_at; updated_at. Contacts attach with `contacts_added_list` / `contacts_removed_list` (the latter seen in PUT sample). [REF]
- Pipelines: `GET /api/selector/deal_pipelines`; stages: `/api/selector/deal_stages` (default pipeline) and `/api/selector/deal_pipelines/[id]/deal_stages` (id, name, deal_pipeline_id). Stage kinds ("Won", "Lost") visible via deals field metadata `choice_type`. Per-stage forecast type and per-stage probability fields: NOT STATED IN DOCS (probability exists on the deal only). [REF]
  f. Activities
- Notes: `POST /api/notes`, `PUT /api/notes/[id]`, `DELETE /api/notes/[id]`; fields description*, targetable_id*, targetable_type* ("Contact" | "SalesAccount" | "Deal"); note GET by id and list: NOT STATED IN DOCS (REF lists only create/update/delete).
- Tasks: `POST /api/tasks`, `GET /api/tasks/[id]`, `GET /api/tasks?filter=<one filter>&include=users|targetable|owner` (filter mandatory, one at a time, e.g. open), `PUT /[id]` (also mark done), `DELETE`. Fields: id, title*, description, due_date* datetime, targetable_id*, targetable_type*, owner_id*, status (0 Open, 1 Completed), creater_id, created_at, updated_at, outcome_id, task_type_id; `task_users_attributes` for collaborators.
- Appointments: `POST/GET/PUT/DELETE /api/appointments[/id]`, list `?filter=<one filter>&include=creater,targetable`. Fields: id, from_date*, end_date*, title*, description, time_zone, location, is_allday, targetable_id/type, creater_id, outcome_id, latitude, longitude, checkedin_at, appointment_attendees_attributes, created_at, updated_at.
- Sales activities (generic activity log): `POST/GET/PUT/DELETE /api/sales_activities[/id]`, list `GET /api/sales_activities?per_page=10&page=1`. Fields: id, title*, sales_activity_type_id*, sales_activity_outcome_id, start_date*, end_date*, notes, owner_id*, targetable_id*, targetable_type* (Contact | SalesAccount | Deal), creater_id, location, latitude, created_at, updated_at.
- Phone calls: `POST /api/phone_calls` (manual call log for an existing contact): call_direction (true incoming, false outgoing), targetable_type, work_number, mobile_number, first_name, last_name, outcome_id, optional note with description. Read/list of calls: NOT STATED IN DOCS.
- Emails: no email resource documented; contacts show `conversations` link ("/contacts/1/conversations?include=email_conversation_recipients,targetable,phone_number,phone_caller,note,user") with `activities` link. Meeting vs appointment: appointments only. [REF]
  g. Products / deal line items
- CPQ Products: `/api/cpq/products` POST/GET/PUT/DELETE, bulk-update `products_bulk_update`, bulk-assign `products_bulk_assign`, bulk-delete, restore, bulk-restore. Fields: id, name* (unique), description, category, is_active, product_code, sku_number, owner_id, valid_till, parent_product, created_at, updated_at. Prices: `api/cpq/products/[id]?include=product_pricings` (add/edit/delete). Product list endpoint: NOT STATED IN DOCS (no list entry in REF contents).
- Deal line items: `api/deals/[id]?include=products` add/edit/delete. Price books: NOT STATED IN DOCS. Documents (quotes): `/api/cpq/cpq_documents` with restore, bulk-restore, `?include=products`. [REF]
  h. Associations
- Contact to accounts: many to many: `sales_accounts: [{"id":1,"is_primary":true},{"id":2,"is_primary":false}]`; legacy single `sales_account_id` "deprecated". Deal belongs to one account (`sales_account_id`) with many contacts (`contacts_added_list`, `contacts_removed_list`). Activities link by `targetable_type` + `targetable_id` (single record). Account hierarchy: `parent_sales_account_id`. Marketing lists: `/api/lists` (create, list, update), `/api/contacts/lists/[id]`, `/api/lists/[id]/add_contacts|remove_contacts|move_contacts`. [REF]
  i. Files and attachments
- Attachment endpoints: NOT STATED IN DOCS (REF). Documents (CPQ) are quote documents, not file attachments.

## 12. Known gaps and quirks

- REF is a legacy-style single page: some code samples are inconsistent (e.g. `.../apicontacts/1?include=owner` missing slash). Treat samples as illustrative.
- Deprecated per REF: contact `email` (use `emails`), `sales_account_id` on contacts (use `sales_accounts`), `email` as upsert unique identifier.
- Validation status code changed 500 to 400 only for accounts signed up on or after 2018-08-17.
- Timestamp doc says UTC `Z`, samples show offsets.
- Limit text conflicts: REF says 1000 per hour per account; LIM1 says by plan 1000/1000/2000/5000 per hour plus 400 per minute; LIM2 says per-agent for non-chat modules. Not reconciled by docs.
- API limits do not apply to Freshsales Classic (LIM2).
- Plans for workflows/webhooks listed in WF by plan names Sprout, Blossom, Garden, Estate, Forest (older naming); the current plan names in LIM1 are Free, Growth, Pro, Enterprise.

## 13. Official SDKs

- NOT READ (time): no official Freshsales REST client library was found in the REF or DEV text. DEV documents the Freshworks App SDK (marketplace apps) only; repo, license, and release dates not read. GitHub org listing request returned HTTP 404 (curl to api.github.com/orgs/freshworks/repos).

## 14. Sources

- https://developers.freshworks.com/crm/api/ (full text read, 14314 lines extracted)
- https://developers.freshworks.com/docs/ (read)
- https://crmsupport.freshworks.com/support/solutions/articles/50000010025-does-freshsales-have-api-request-limits-for-an-account-
- https://crmsupport.freshworks.com/support/solutions/articles/50000010517-api-limits-for-sales-and-support-products-in-freshworks
- https://support.freshsales.io/support/solutions/articles/228432-how-to-configure-workflow-
- Tried, 404: https://support.freshsales.io/en/support/solutions/articles/50000002371-api-rate-limits
- Web search used only to discover the three support URLs above; third-party pages not used as facts.
