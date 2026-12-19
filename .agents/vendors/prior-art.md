# CRM prior art (facts only). Gathered 2026-12-13.
Legend: "NOT READ" = I did not read it (page 404, redirect, truncated, or not fetched). "NOT STATED IN DOCS" = page read, fact absent.
GitHub data: api.github.com (curl; gh for releases/latest after curl rate limit). Downloads: api.npmjs.org.

## PART A. Unified CRM APIs and libraries

A1 Merge (CRM) - https://docs.merge.dev/crm/overview/ - hosted service. License n/a. Language n/a (SDKs not read).
 CRMs covered: NOT READ (list page https://docs.merge.dev/integrations/crm/supported-fields gave no list). Objects: NOT READ (overview mentions contacts, deals, leads).
 Custom fields: Field Mapping (integration-wide or per linked account); needs Remote Data enabled; Professional and Enterprise plans (https://docs.merge.dev/supplemental-data/field-mappings/overview/).
 Incremental: `modified_after` timestamp param. Webhooks: recommended alongside polling; details NOT READ.

A2 Unified.to - https://docs.unified.to/crm/overview - hosted service. Language n/a.
 CRMs: Salesforce, HubSpot, Pipedrive, Zoho CRM, Microsoft Dynamics, Close, Copper, "many others"; self-hosted EspoCRM, eWay-CRM, Lime CRM; HighLevel.
 Objects: companies, contacts, deals, events, leads, pipelines. Custom fields: NOT READ (guide URL 404).
 Incremental: NOT READ. Page says every request goes live to the source, no caching. Webhooks: page says "Built-in webhook support for real-time CRM data updates"; mechanism NOT READ.

A3 Apideck CRM - https://developers.apideck.com/apis/crm/reference - hosted service.
 Objects: companies, contacts, opportunities, leads, pipelines, lists (and members), notes, users, activities, custom object schemas and custom objects.
 CRM list: NOT READ. Custom fields: only custom objects/schemas confirmed on this page; custom-fields guide URL 404. updated_since and webhooks: NOT READ.

A4 Nango - https://github.com/NangoHQ/nango - open-source self-hostable server (also hosted). License: GitHub reports NOASSERTION (custom license file; not read). Language: TypeScript.
 Last release v0.72.8 on 2026-12-08; last push 2026-12-13; 13449 stars; not archived.
 Prebuilt unified CRM API, objects, custom fields, sync and webhook mechanics: NOT READ (docs URL https://nango.dev/docs/guides/primitives/unified-apis returned 404).

A5 Revert - https://github.com/revertinc/revert - open-source self-hosted server (docker-compose). License AGPL-3.0. Language TypeScript.
 Last release v1.7.1 on 2024-05-13; last push 2025-04-07; 1016 stars; not archived.
 CRMs (README): Salesforce, HubSpot, Zoho CRM, Pipedrive, Close CRM; Zendesk Sell and MS 365 unchecked (roadmap).
 Objects, custom fields, webhooks/sync: NOT STATED IN README (full docs NOT READ).

A6 Paragon - https://docs.useparagon.com/ - hosted service. Language n/a. Repo useparagon/paragon-sdk: 404 on GitHub (no public repo found at that name).
 Landing page names ActionKit (webhook triggers and CRUD tools) and Managed Sync (data pipelines). Unified CRM objects, CRMs, custom fields: NOT STATED IN DOCS on landing page; Managed Sync pages NOT READ.

A7 Integration.app (now Membrane) - https://docs.integration.app/ redirects to https://docs.getmembrane.com/ - hosted service.
 Universal layer (e.g. a "Create Contact" action working with any CRM). Custom fields: supported at Connection layer ("Custom field mapping for a particular HubSpot account"). Webhooks: events for new/updated/deleted records "via webhooks or polling". Unified objects list and incremental sync: NOT STATED IN DOCS on page read.

A8 hotglue - https://docs.hotglue.com/ - hosted service plus open-source Singer-based connectors. Repo hotgluexyz/gluestick: MIT, Python, release v3.0.22 on 2026-11-03, last push 2026-11-30, 40 stars. Repo hotgluexyz/tap-hubspot: AGPL-3.0, last push 2026-10-30.
 Landing page: CRM connectors incl. Salesforce, HubSpot; "snapshots" for stateful integrations. Unified CRM API, objects, custom fields, webhooks: NOT STATED IN DOCS on page read.

A9 Kombo - https://docs.kombo.dev/ - hosted service. No CRM product: categories listed are HRIS, Payroll (closed beta), LMS, ATS, ATS-Assessment.

A10 Vessel - docs.vessel.land does not resolve (DNS ENOTFOUND). Status, CRMs, objects, sync: NOT READ.
 npm package @vesselapi/nodesdk: "Unified CRM API" SDK, last publish 2023-12-19, 275 downloads last week (2026-12-06..12). Source: npm registry.

### npm search results (queries "unified crm", "crm api salesforce hubspot", plus one more). Most hits are unrelated ("unified" = markdown tooling). Relevant, up to 10:
N1 @vesselapi/nodesdk - Vessel API Node SDK, unified CRM API - 275 weekly - last publish 2023-12-19
N2 @hubspot/api-client - official HubSpot Node client - 2,866,785 weekly - 2026-11-02 (single CRM)
N3 @hubspot/sdk - official TypeScript HubSpot library - weekly NOT READ - 2026-10-15 (single CRM)
N4 jsforce - Salesforce API library for JS - 1,552,560 weekly - 2026-11-22 (single CRM)
N5 @jsforce/jsforce-node - Salesforce API library - weekly NOT READ - 2026-11-22 (single CRM)
N6 @wirecat/hubspot-cli - HubSpot CRM CLI for AI agents, local copy of deals/contacts/companies - 1,377 weekly - 2026-12-10 (single CRM)
N7 @memberjunction/actions-bizapps-crm - "CRM system integration actions for MemberJunction" - weekly NOT READ - 2026-12-08
N8 hubspot-mcp-server - HubSpot CRM MCP server - weekly NOT READ - 2026-05-12 (single CRM)
Finding: only N1 and N7 appear to be multi-CRM wrappers; N7 scope not read. No multi-CRM open-source npm library surfaced in these searches.

## PART B. Candidate CRMs
Format: API | auth | free dev/sandbox | deals/pipelines | lead object | custom fields via API | modified-since filter | rate limits | source

B1 Close - REST (yes) | API key (HTTP Basic) and OAuth 2.0 | free dev/sandbox: NOT STATED IN DOCS | Opportunities: yes (resource page exists) | Leads: yes (core object) | yes (Lead, Opportunity, Contact, Shared custom field resources) | date_updated filter: NOT STATED IN DOCS (Advanced Filtering page lists fields, field list NOT READ) | per endpoint group; per-org limit is 3x per-key limit; 429 with `rate_reset`; numbers NOT STATED on page read | https://developer.close.com/ , /api/overview/rate-limits.md , /llms.txt

B2 Copper - REST JSON (yes) | API key via headers X-PW-AccessToken, X-PW-Application=developer_api, X-PW-UserEmail; OAuth 2.0 documented in nav | free dev: NOT STATED IN DOCS | Opportunities, pipelines, pipeline stages: yes | Leads: yes (CRUD, convert, upsert, search) | yes (custom field definitions) | minimum_modified_date: NOT STATED on pages read (Lead has date_modified field; search page 404) | 180 requests/min rolling; bulk 3 req/s; 429 | https://developer.copper.com/ , /introduction/requests.html , /leads/overview.html

B3 Insightly - REST v3.1 (yes) | API key via HTTP Basic (key as username) | sandbox exists (docs mention "In the sandbox"); free dev account NOT STATED | Opportunities/Search yes; pipelines NOT STATED on page read | Leads: Leads/Search yes | yes (/CustomFields, set in body) | updated_after_utc shown on Contacts/Search only; other objects NOT STATED | 10 req/s per instance; daily quota Free 1,000 / Legacy 20,000 / Plus 40,000 / Professional 60,000 / Enterprise 100,000, rolling 24h; 429 | https://api.insightly.com/v3.1/Help

B4 monday CRM - GraphQL (monday platform API; rate-limit page confirms queries/complexity) | OAuth (new apps OAuth 2.1; OAuth 2.0 legacy) and personal API token | dev sandbox: NOT STATED IN DOCS on pages read | deals/pipelines: NOT READ (CRM product pages not fetched) | lead object: NOT READ | custom fields: NOT READ | modified-since: NOT READ | limits: 5M complexity per query; daily calls Free 200, Standard/Basic 1,000, Pro/Trial 10,000, Enterprise 25,000; per-minute queries Enterprise 5,000, Pro 2,500, other 1,000; IP 5,000 per 10 s | https://developer.monday.com/api-reference/docs/rate-limits , https://developer.monday.com/apps/docs/oauth ; support article returned 403

B5 Attio - REST JSON over HTTPS (yes) | API key (single workspace, Bearer) and OAuth 2.0 (Authorization Code; recommended for multi-workspace) | free dev account: NOT STATED IN DOCS | deals, lists: NOT STATED on overview page; NOT READ | lead object: NOT READ | custom attributes: NOT READ | modified filter: NOT READ (filtering and sorting guide exists) | reads 100 req/s, writes 25 req/s; 429 with Retry-After; complexity scores on list records/entries over a 10 s window | https://docs.attio.com/rest-api/overview , /rest-api/guides/rate-limiting , /rest-api/guides/authentication. Webhooks guide exists.

B6 Keap - REST (yes; Keap Core API 177 endpoints in 43 groups; Services API has sales pipeline, 28 endpoints) | OAuth 2.0 Bearer (API key mentioned only in sample variable name) | Keap Sandbox: page says available at /sandbox | pipelines: Services API "sales pipeline" (details NOT READ) | lead object: NOT READ | custom fields: NOT READ | since filter: NOT READ | rate limits: NOT STATED IN DOCS on pages read | https://developer.keap.com/docs/rest/

B7 SugarCRM - REST (yes) | OAuth 2.0 token endpoint with username/password grant plus refresh token (access token default 3600 s) | free dev: NOT READ | Opportunities/Leads modules: NOT READ | custom fields: NOT READ | filter: date filter operators ($dateRange, $dateBetween) documented; date_modified field use NOT READ | rate limits: NOT STATED IN DOCS on page read | https://support.sugarai.com/documentation/sugar_developer/sugar_developer_guide_14.0/integration/web_services/rest_api/

B8 Nutshell - REST and JSON-RPC (yes) | auth guide exists, content NOT READ | sandbox: NOT STATED IN DOCS | pipelines (stagesets, stages): yes | Leads: yes (leads are the deal object; separate prospect object NOT READ) | custom fields: yes (accounts, leads, contacts) | modified filter: NOT STATED IN DOCS (Filters guide exists, NOT READ) | rate limits: NOT STATED IN DOCS | https://developers.nutshell.com/

B9 Capsule - REST API v2 | auth: NOT READ (auth page 404; nav lists Authentication) | free dev account: NOT READ | Opportunity and Pipeline operations: yes (listed) | separate lead object: NOT STATED on page read | Custom Fields: yes (listed) | since filter: NOT READ | rate limits: NOT READ | https://developer.capsulecrm.com/

B10 Odoo CRM - XML-RPC external API (page names XML-RPC only; JSON-RPC/REST not stated in first 100k chars) | API key replaces password, login unchanged | external API only on Custom plans (not One App Free or Standard); demo DB requestable at demo.odoo.com/start | crm.lead pipelines/stages: NOT READ | lead object: NOT READ | custom fields: NOT READ | write_date filter: NOT READ | rate limits: NOT READ | last 34k chars of page not read | https://www.odoo.com/documentation/18.0/developer/reference/external_api.html

B11 Bitrix24 - REST (yes) | webhooks (inbound) and applications; OAuth 2.0 not detailed on page | free account: NOT STATED IN DOCS | deals: yes (listed) | leads: yes (listed) | custom fields: NOT READ | DATE_MODIFY filter: NOT READ | leaky bucket per IP+instance: standard threshold 50, drops 2/s; enterprise 250, drops 5/s; 503 QUERY_LIMIT_EXCEEDED; resource limit 420 s method time per 10 min, then 5 min block (429); batch max 50 calls; lists 50 records/page | https://apidocs.bitrix24.com/ , https://apidocs.bitrix24.com/limits.html

B12 Twenty - REST and GraphQL (yes), webhooks on record change | API key (Bearer; Settings > Developers > API; role-scoped) and OAuth for external apps | free dev: self-host with Docker Compose (docs); hosted free account NOT STATED IN DOCS | Opportunities listed as a standard Core object; fields NOT READ | separate lead object: NOT STATED IN DOCS | custom fields: yes via Metadata API POST /rest/metadata/fields (one per request) | updatedAt filter: NOT STATED IN DOCS (updatedAt is a default returned field; filter syntax not described) | 100 req/min per workspace, max 100/s; 429; self-host adjustable via API_RATE_LIMITING_* env vars | https://docs.twenty.com/developers/introduction , /developers/extend/api.md . Repo twentyhq/twenty: license NOASSERTION, TypeScript, release v2.70.0 on 2026-12-07, pushed 2026-12-13, 62213 stars.

B13 folk - REST JSON at https://api.folk.app, HTTPS only (yes) | auth: NOT READ (page https://developer.folk.app/api-reference/authentication.md exists) | dev account: NOT READ | deals: page exists (core-concepts/deals.md), content NOT READ | lead object: NOT READ | custom fields: page exists (custom-fields.md; group custom fields endpoints), content NOT READ | filtering page exists, modified filter NOT READ | rate limits: NOT READ (api-reference/rate-limits.md exists) | webhooks: yes (about, events, create, deliveries pages) | https://developer.folk.app/llms.txt

B14 Less Annoying CRM - public API: NOT READ (both attempted URLs 404; vendor API page not located). All other facts NOT READ.
