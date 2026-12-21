# Salesforce Sales Cloud API: facts from official sources

Fact gathering only. Retrieved 2026-12-13.
Source abbreviations (all under https://developer.salesforce.com/docs/ unless noted; page text fetched via the docs content endpoint, release shown in docs: "Summer '26 (API version 67.0)", doc version 262.0):

- REST = atlas.en-us.api_rest.meta/api_rest/<page>.htm (REST API Developer Guide)
- OBJ = atlas.en-us.object_reference.meta/object_reference/<page>.htm (Object Reference)
- LIM = atlas.en-us.salesforce_app_limits_cheatsheet.meta/salesforce_app_limits_cheatsheet/<page>.htm (Developer Limits and Allocations Quick Reference)
- CDC = atlas.en-us.change_data_capture.meta/change_data_capture/<page>.htm
- BULK = atlas.en-us.api_asynch.meta/api_asynch/<page>.htm (Bulk API 2.0 and Bulk API Developer Guide)
- SOQL = atlas.en-us.soql_sosl.meta/soql_sosl/<page>.htm
- OIDC = https://login.salesforce.com/.well-known/openid-configuration (machine-readable, official)
- Limitation of this run: Salesforce Help (help.salesforce.com) pages are JavaScript-rendered and the headless browser tool was locked by another process ("Browser is already in use"), so Help pages (OAuth flows, refresh token policy, external client apps) were NOT READ. Items that depend on them are marked NOT READ (time/tool) or NOT STATED IN DOCS (for the pages that were read).

## 1. Product and API identity

- Product: Salesforce Sales Cloud, on the Salesforce Platform. Standard objects (Account, Contact, Lead, Opportunity, ...) are exposed by the Lightning Platform REST API. Source: REST intro_what_is_rest_api.htm; OBJ pages.
- API name and version: "REST API" in the "REST API Developer Guide", current version "Summer '26 (API version 67.0)" (release_version 67.0, doc_version 262.0). Source: TOC JSON https://developer.salesforce.com/docs/get_document/atlas.en-us.api_rest.meta
- Editions: Enterprise, Performance, Unlimited, Developer (API on by default); Professional with API as add-on. See section 2. Source: REST intro_rest_compatible_editions.htm
- Base URL pattern: https://MyDomainName.my.salesforce.com/services/data/v67.0/... (curl examples). Source: REST resources_record_count.htm ("curl https:// MyDomainName .my.salesforce.com/services/data/v67.0/limits/recordCount?sObjects=Account,Contact -H "Authorization: Bearer token"").
- Version discovery: GET /services/data/ lists versions (Versions resource, "calls to the Versions URI, / , ... do not count towards your org's limit"). Source: REST headers.htm (Limit Info Header), resources_versions.htm (listed in TOC; page not opened).
- Production login host: https://login.salesforce.com (OIDC issuer). Sandbox login host: NOT STATED IN DOCS pages read (test.salesforce.com is not mentioned in the pages read; check Help "OAuth endpoints"). Sandbox orgs get their own My Domain URL (xxx.sandbox.my.salesforce.com): NOT STATED IN DOCS pages read.
- API style: REST resources (JSON or XML; each resource page lists "Formats: JSON, XML"); query language SOQL; search language SOSL. Also exists: SOAP API, Bulk API 2.0 (REST based, CSV), Composite resources, Pub/Sub API (gRPC) for events. Source: REST resources_query.htm; BULK bulk_api_2_0.htm; CDC cdc_message_structure.htm.
- Data format: JSON default in examples; XML supported. Bulk API 2.0 ingest uses CSV; Pub/Sub API events are Apache Avro binary ("the received event message is in binary Apache Avro format"). Source: BULK bulk_api_2_0_ingest.htm; CDC cdc_message_structure.htm.
- Version pinning: the version is part of the URL path (/services/data/vXX.X/). Support policy: "Salesforce is committed to supporting each API version for a minimum of 3 years from the date of first release." "Versions 31.0 through 66.0: Supported." "Versions 21.0 through 30.0: As of Summer '25, these versions are retired and unavailable." "Versions 7.0 through 20.0: As of Summer '22 ... retired". Retired versions return 410:GONE. At least 1 year notice before end of support. Source: REST api_rest_eol.htm.
- Change event subscriptions ignore the client's API version: "the subscription uses the latest API version regardless of the API version that the client uses." Source: CDC cdc_message_structure.htm.
- Response header "Warning" is returned when a deprecated API version is used. Source: REST headers.htm.

## 2. Developer access

- Free developer org: Developer Edition, sign up at developer.salesforce.com/signup. "Developer Edition provides a free and easy solution so that you can use Salesforce for testing and development." Data storage maximum 5 MB. Source: REST quickstart_dev_org.htm.
- API access by edition: "API access is enabled by default in Enterprise, Performance, Unlimited, and Developer Edition orgs. Professional Edition orgs can add API access as an add-on." Without it, error API_DISABLED_FOR_ORG. Source: REST intro_rest_compatible_editions.htm.
- User permission: "a user must have the API Enabled permission turned on in the user profile". The Salesforce Integration user license exists for "system-to-system integration users" limited to API-only. Source: same page.
- Isolated environments recommended: Developer Edition org, sandbox, scratch org. Source: same page.
- Sandbox API allocation: Full Sandbox 5,000,000 calls per 24 h (not created from a template; template values otherwise). Sandboxes and Developer Edition cannot go over the daily limit ("This ability only applies to paid orgs in active status. It doesn't apply to trial orgs, Developer Edition, or sandboxes."). Source: LIM salesforce_app_limits_platform_api.htm.
- Other sandbox types (Developer, Developer Pro, Partial Copy) API limits: NOT STATED IN DOCS (page read: LIM salesforce_app_limits_platform_api.htm; it points to Help "Sandbox Types and Templates").
- Marketplace (AppExchange) listing or security review required before production use by other companies' customers: NOT STATED IN DOCS (pages read: REST intro_oauth_and_connected_apps.htm, intro_rest_compatible_editions.htm, LIM salesforce_app_limits_platform_api.htm). Note from LIM: "API calls made from installed managed packages, count against your org limit."
- Fees for API use: no separate fee stated; calls consume the org's license-based allocation (section 5). Extra capacity via "purchased API Call Add-Ons" or licenses ("use Your Account App to buy additional user licenses or extra API calls"). Prices: NOT STATED IN DOCS. Source: LIM salesforce_app_limits_platform_api.htm.
- Event add-on: "To increase your event delivery allocation ... purchase an add-on for additional change events." Source: CDC cdc_allocations.htm.
- Change Data Capture availability: "Available in: Enterprise, Performance, Unlimited, and Developer editions." Source: CDC cdc_intro.htm.
- Bulk API 2.0 availability: "enabled by default for Performance, Unlimited, Enterprise, and Developer Editions." Source: BULK bulk_api_2_0.htm.

## 3. Authentication

Sources: OIDC discovery document; REST intro_oauth_and_connected_apps.htm. Help pages on flows NOT READ (tool locked).

- Method: OAuth 2.0 via an "external client app or a connected app and an OAuth 2.0 authorization flow." Source: REST intro_oauth_and_connected_apps.htm.
- Connected apps vs external client apps (ECA): "Creating connected apps is restricted as of Spring '26. You can continue to use existing connected apps during and after Spring '26. However, we recommend using external client apps instead. If you must continue creating connected apps, contact Salesforce Support." Docs link title: "New connected apps can no longer be created in Spring '26". Source: REST intro_oauth_and_connected_apps.htm (Important note). Details of the Help article (005228017): NOT READ (tool).
- Endpoints (OIDC discovery, login.salesforce.com):
  - authorization_endpoint: https://login.salesforce.com/services/oauth2/authorize
  - token_endpoint: https://login.salesforce.com/services/oauth2/token
  - revocation_endpoint: https://login.salesforce.com/services/oauth2/revoke
  - introspection_endpoint: https://login.salesforce.com/services/oauth2/introspect
  - userinfo_endpoint: https://login.salesforce.com/services/oauth2/userinfo
  - jwks_uri: https://login.salesforce.com/id/keys
  - registration_endpoint: https://login.salesforce.com/services/oauth2/register
  - mTLS aliases on port 8443 for token, revocation, introspection.
- OIDC grant_types_supported (as listed by the discovery document): "authorization_code", "refresh_token". (Other flows such as client credentials or JWT bearer exist in Salesforce but are NOT STATED in the discovery document; Help pages NOT READ.)
- response_types_supported: code, token, "token id_token".
- PKCE: code_challenge_methods_supported = ["S256"]. Whether PKCE is required or optional per app: NOT STATED IN DOCS pages read (Help web server flow page NOT READ).
- token_endpoint_auth_methods_supported: client_secret_post, client_secret_basic, private_key_jwt, tls_client_auth. DPoP signing algs listed (dpop_signing_alg_values_supported RS256..ES384); tls_client_certificate_bound_access_tokens true.
- Scopes (scopes_supported, OIDC document): includes api, refresh_token, offline_access, id, openid, profile, email, address, phone, full, web, content, lightning, visualforce, chatter_api, custom_permissions, wave_api, pardot_api, cdp_api (and other Data Cloud, einstein, mcp_api, a2a_api scopes). Meaning of each scope (for example "api" = access REST/SOAP APIs, "full" = full access) is NOT STATED IN DOCS pages read. The brief's "CRM read/write" split: NOT STATED; no read-only versus write-only CRM scope appears in the list. Record-level access is governed by the user profile/permissions ("API Enabled" permission, object permissions).
- Access token lifetime: no number is given. "The connected app's session timeout value determines when an access token is no longer valid and when to apply for a new one using a refresh token." Source: https://developer.salesforce.com/docs/platform/mobile-sdk/guide/oauth-refresh-token-flow.html. The token response carries no expires_in (sample in https://developer.salesforce.com/docs/atlas.en-us.chatterapi.meta/chatterapi/quickstart_connecting.htm).
- Refresh token lifetime, rotation, admin policies ("refresh token policy" in the app's OAuth policies): NOT STATED IN DOCS pages read (Help pages NOT READ).
- Revoke: POST to /services/oauth2/revoke with the form field token=<token>. "If a refresh token is included, Salesforce revokes it and any associated access tokens." Source: https://developer.salesforce.com/docs/platform/mobile-sdk/guide/oauth-revoking-tokens.html.
- Instance host in token response: the token response's instance_url field (and My Domain). The REST docs read show requests against https://MyDomainName.my.salesforce.com; the word "instance_url" does not occur in the REST pages read (grep over fetched pages found no match). The statement "use the instance_url from the token response" is therefore NOT STATED IN DOCS pages read (Help OAuth web server flow page NOT READ).
- Bearer usage: header "Authorization: Bearer token" on every resource page. Source: REST resources_query.htm etc.
- Error on bad token: HTTP 401 "The session ID or OAuth token used has expired or is invalid. The response body contains the message and errorCode." Source: REST errorcodes.htm.
- Org-level switches for API: API Enabled profile permission, API_DISABLED_FOR_ORG error. Source: REST intro_rest_compatible_editions.htm.

## 4. Tenancy

- One org = one tenant. Requests are made against the org's own My Domain host (https://MyDomainName.my.salesforce.com). Source: REST resources_record_count.htm examples.
- Identifier and how obtained after OAuth: the token response's id is the identity URL, whose path holds the org id then the user id: https://login.salesforce.com/id/00Dx0000000BV7z/005x00000012Q9P. Source: https://developer.salesforce.com/docs/platform/mobile-sdk/guide/oauth-using-identity-urls.html. The organization_id claim also exists in the OIDC claims.
- One token reaching several accounts/orgs: NOT STATED IN DOCS pages read. A token is issued to a user in one org (inferred from "Limits and allocations are enforced against the aggregate of all API calls made to the org", LIM salesforce_app_limits_platform_api.htm); not stated explicitly.
- Org-wide limits: "Limits and allocations are not on a per-user basis." Source: LIM.

## 5. Rate limits and concurrency

Source: LIM salesforce_app_limits_platform_api.htm, unless noted.

- Total API requests per rolling 24 hours, per org (aggregate, not per user):
  - Developer Edition: 15,000.
  - Enterprise Edition (and Professional with API): 100,000 + (number of licenses x calls per license type) + purchased API Call Add-Ons. Per license: Salesforce 1,000; Salesforce Platform 1,000; Lightning Platform One App 200; Customer Community 0; Customer Community Login 0; Customer Community Plus 200; Customer Community Plus Login 10; Partner Community 200; Partner Community Login 10; Lightning Platform Starter 200 per member; Lightning Platform Plus 1000 per member; External Identity 25,000 -> 70,000, 250,000 -> 750,000, 1,000,000 -> 4,000,000.
  - Unlimited and Performance: same formula; Salesforce 5,000; Salesforce Platform 5,000; Lightning Platform Plus 5,000 per member; others as above.
  - Full Sandbox: 5,000,000 (not template based).
  - Example given: "Enterprise Edition org with 15 Salesforce licenses, the request limit is 115,000 requests (100,000 plus 15 licenses x 1,000 calls)."
  - "Load, performance, and other system issues can prevent you from using your entire allocation of calls in a 24-hour period."
- APIs that count: "Lightning Platform REST API, the Lightning Platform SOAP API, Bulk API, Bulk API 2.0, and most Connect REST APIs." Calls from certain Salesforce connected apps (for example the mobile app) do not count. Calls with DebuggingHeader have a separate 1,000 per 24 h allocation.
- Overage: "If your org reaches or exceeds its daily API request limit, Salesforce still lets the operations proceed by a certain amount, if possible ... A hard cap is in place". Applies only to paid active orgs. Exact overage size: NOT STATED IN DOCS (page read).
- Concurrent long-running requests (20 seconds or longer): Developer Edition and Trial 5; Production and Sandboxes 25. Exceeding returns REQUEST_LIMIT_EXCEEDED. "There isn't a limit on the number of concurrent requests shorter than 20 seconds." Per-second rate limit: NOT STATED IN DOCS (page read).
- Timeout: REST and SOAP calls 10 minutes (except queries; query timeout per SOQL limits); error QUERY_TIMEOUT for REST. Composite: timeout applies to the entire composite request.
- Request size: combined URI + headers 16,384 bytes; 414 URI Too Long, 431 Request Header Fields Too Large. Recommended public URI 2000 chars, headers about 8000 bytes.
- Status code when exceeded: 403 "If the error code is REQUEST_LIMIT_EXCEEDED, you've exceeded API request limits in your org." Source: REST errorcodes.htm. Retry-After header: NOT STATED IN DOCS (pages read: errorcodes.htm, headers.htm).
- Limit headers: response header "Limit Info Header" returned on each REST request (except calls to the Versions URI). The exact format string (Sforce-Limit-Info: api-usage=x/y) appears in LIM as "Information returned in the Sforce-Limit-Info response header for REST APIs." Format of value: NOT STATED IN DOCS (REST headers.htm lists only a summary).
- Limits resource: GET /services/data/v67.0/limits/ returns max and remaining per limit (accurate within five minutes); needs View Setup and Configuration; keys include DailyApiRequests, DailyBulkApiBatches, DailyBulkV2QueryJobs, DailyBulkV2QueryFileStorageMB, HourlyPublishedPlatformEvents, SingleEmail, MassEmail. Source: REST resources_limits.htm.
- Bulk limits (BULK + LIM salesforce_app_limits_platform_bulkapi.htm):
  - 15,000 batches per rolling 24 h, shared by Bulk API and Bulk API 2.0; only Bulk 2.0 ingest consumes batches, query jobs do not.
  - 150,000,000 records per 24 h for ingest.
  - Bulk 2.0 ingest: 150 MB per job (base64 encoded; docs advise about 100 MB of raw data), 131,072 characters per field, 5,000 fields per record, 400,000 characters per record; job open at most 24 hours; results retrievable 7 days.
  - Bulk 2.0 query: 10,000 query jobs per 24 h, 1 TB total query results per 24 h, results retrievable 7 days.
- SOQL limits (LIM salesforce_app_limits_platform_soslsoql.htm): statement 100,000 characters; 2,000 rows per request page; query timeout 32 minutes total (2 min execute, 30 min process); strings in WHERE 4,000 characters; 55 child-to-parent relationships, 20 parent-to-child, 5 levels; junction IDs 500.
- Composite: Composite Batch up to 25 subrequests ("Each subrequest counts against rate limits"); Composite (non-batch) up to 25 subrequests, of which up to 5 may be sObject Collections or query operations, and "The entire series of requests counts as a single call toward your API limits"; sObject Collections: "The entire request counts as a single call toward your API limits." Sources: REST resources_composite_batch.htm, requests_composite.htm, resources_composite_sobjects_collections.htm.
- Change events: concurrent CometD clients 2,000 (Performance/Unlimited), 1,000 (Enterprise), 20 (Developer); max event message 1 MB; event delivery per 24 h shared by Pub/Sub API, CometD, empApi, event relays: 50,000 (Performance/Unlimited), 25,000 (Enterprise), 10,000 (Developer); selected entities across channels 5 (Enterprise, Developer); custom channels 100. Source: CDC cdc_allocations.htm.
- Email: SingleEmail and MassEmail daily limits exist (values per org); numbers NOT READ.

## 6. Pagination, filtering, search, incremental sync

- List paging: SOQL query. "up to 2,000 records can be returned at a time in a synchronous request"; the batch may be smaller. Response: totalSize, done, nextRecordsUrl (for example /services/data/v67.0/query/01gRO0000016PIAYA2-500), records[]. Next batch via the Query More Results resource using nextRecordsUrl. Source: REST resources_query.htm.
- Batch size: default and maximum 2,000; set with Query Options header batchSize (REST). With 2+ long-text custom fields in SOAP the max is 200. Source: SOQL sforce_api_calls_soql_changing_batch_size.htm; LIM (SOAP).
- LIMIT and OFFSET: "The maximum offset is 2,000 rows." Larger values give NUMBER_OUTSIDE_VALID_RANGE. Source: SOQL sforce_api_calls_soql_select_offset.htm.
- Query result availability: query locator results valid "2 days, including results in nested queries" (LIM SOQL table, "Availability").
- Filtering: SOQL WHERE on any field with Filter property (object pages list "Properties: ... Filter ..."). "Changed since" via SOQL: filter on SystemModstamp or LastModifiedDate (fields exist per getUpdated doc: "The call uses the SystemModstamp field to determine an object's add or change date. If SystemModstamp isn't available, the call uses LastModifiedDate.").
- getUpdated: GET /services/data/vXX.X/sobjects/{sObject}/updated/?start=...&end=... (REST version 31.0+). Max 30 days back; max 600,000 IDs else EXCEEDED_ID_LIMIT; seconds ignored; times UTC. Response: ids[], latestDateCovered. Source: REST resources_getupdated.htm.
- getDeleted: GET /services/data/vXX.X/sobjects/{sObject}/deleted/?start=...&end=... (REST 29.0+). Results no more than 15 days back (earlier if Recycle Bin purged); 600,000 ID limit; "A background process that runs every two hours purges records that have been in an organization's delete log for more than two hours if the number of records is above a certain limit." Response: deletedRecords[] (id + deletedDate), earliestDateAvailable, latestDateCovered. Only records the session user can access. Source: REST resources_getdeleted.htm.
- QueryAll: GET /queryAll?q=... returns "records that are soft deleted due to a merge or delete" and archived task and event records (REST 29.0+). Query it with IsDeleted = true filter style (IsDeleted field exists, e.g. Contact "Indicates whether the object has been moved to the Recycle Bin"). Source: REST resources_queryall.htm; OBJ contact.
- Merged records: MasterRecordId on the deleted record "contains the ID of the record that was kept". Source: OBJ account, contact, lead.
- Change events (CDC): create, update, delete, undelete events; channel /data/ChangeEvents or /data/AccountChangeEvent etc. Retention: events stored 72 hours ("stored for the retention period of 72 hours", CDC cdc_considerations.htm / cdc_allocations.htm); replay by Replay ID with Pub/Sub API and CometD.
- Search: SOSL (FIND {..} IN .. RETURNING ..), REST /search/?q= and Parameterized Search; 2,000 rows max per SOSL query; SearchQuery over 10,000 characters returns no rows. Source: LIM soslsoql; REST TOC.
- Query languages: SOQL (no JOIN keyword; relationship queries), SOSL. Aggregate and other function details: NOT READ (sforce_api_calls_soql_select.htm fetched but not summarized here).
- Record count: GET /limits/recordCount?sObjects=Account,Contact (cached snapshot; "may not accurately represent"); exact count via SELECT count(). Source: REST resources_record_count.htm.
- Bulk API 2.0:
  - Ingest: create job, upload CSV, "Upload Complete" request required, poll, get successful/failed/unprocessed results. Operations insert, update, upsert, delete.
  - Query: create query job with SOQL; results by locator and maxRecords; "Get Parallel Results" returns up to five URIs; designed for "2,000 records or more"; platform event BulkApi2JobEvent (Beta).
  - Endpoints: paths (/services/data/vXX.X/jobs/ingest, /jobs/query) are NOT STATED IN DOCS in the topic summaries read (BULK bulk_api_2_0_ingest.htm, query_bulk_api_2_0.htm list the operations only).
  - Guidance: "Jobs with fewer than 2,000 records should involve 'bulkified' synchronous calls in REST (for example, Composite) or SOAP."
- sObject Collections: multiple records in one request (REST 42.0+). Create, update and delete take up to 200 records each ("The list can contain up to 200 objects"; delete: "A list of up to 200 IDs"); answers are 200 with one result per record, `success` and `errors` (`statusCode`, `message`, `fields`); with `allOrNone` the other records fail with `ALL_OR_NONE_OPERATION_ROLLED_BACK`. Sources: REST resources_composite_sobjects_collections_create.htm, resources_composite_sobjects_collections_update.htm, resources_composite_sobjects_collections_delete.htm (262.0).
- Composite: `POST /services/data/vXX.X/composite` with `allOrNone`, `collateSubrequests` and `compositeRequest` (each `method`, `url` starting `/services/data/vXX.X/`, `referenceId`, `body`); a reference `@{ref.id}` may be used in the body or URL of a later subrequest. It answers 200 with `compositeResponse`, one `{ body, httpHeaders, httpStatusCode, referenceId }` per subrequest; with `allOrNone: true` a failure rolls back the whole request, and the other subrequests answer 400 `PROCESSING_HALTED`. A composite `allOrNone: true` overrides that of its sObject Collections subrequests, whose failed result can still have `httpStatusCode` 200 with `success: false` items. Sources: REST resources_composite_composite_post.htm, requests_composite.htm, resources_composite_subrequest_result.htm, resources_composite_allornone.htm (262.0).

## 7. Webhooks and change events

- Native outbound webhooks with HMAC signature: NOT STATED IN DOCS (pages read: CDC cdc_intro.htm, cdc_subscribe.htm, cdc_considerations.htm). Salesforce event delivery is pull/subscribe based.
- Change Data Capture (editions: Enterprise, Performance, Unlimited, Developer): "Receive near-real-time changes of Salesforce records". Changes: create, update, delete, undelete.
- Objects: "all custom objects defined in your Salesforce org and a subset of standard objects"; list is "StandardObjectName ChangeEvent in the Object Reference". Objects must be selected (Setup Change Data Capture page, or Metadata/Tooling API). Source: CDC cdc_object_support.htm, cdc_subscribe_channels.htm.
- Subscribe methods: Pub/Sub API (gRPC, HTTP/2, Avro), CometD (Streaming API), empApi Lightning component, event relays, Apex triggers. Source: CDC cdc_subscribe.htm.
- Channels: /data/ChangeEvents (all selected entities), /data/AccountChangeEvent (single standard entity), /data/Employee__ChangeEvent (custom object), custom channel /data/YourChannelName__chn. Channel name case sensitive.
- Payload shape: full-ish "change event": ChangeEventHeader {entityName, recordIds[], changeType, changeOrigin, transactionKey, sequenceNumber, commitTimestamp, commitNumber, commitUser, nulledFields[], diffFields[], changedFields[]} plus the new or changed field values. Unchanged fields are not included unless event enrichment (extra fields) is configured. Fields not included: IsDeleted, SystemModstamp, derived/formula fields (except roll-up summary and custom formula fields). Source: CDC cdc_message_structure.htm; cdc_subscribe.htm ("Enrich Change Events with Extra Fields").
- changeType example: "CREATE". Other values (UPDATE, DELETE, UNDELETE, GAP_*, OVERFLOW): GAP and overflow event types are described in CDC cdc_other_events.htm; exact enum strings for others NOT READ.
- Merged events: "sometimes change events for one transaction are merged into one event if the same change occurred in multiple records of the same object type during one second."
- Gap events: sent "to inform subscribers about errors, or if it's not possible to generate change events"; header only, no fields. Overflow events for very large transactions. Messages over 1 MB are replaced by a gap event.
- Schema: REST /event/eventSchema/<Schema_ID>?payloadFormat=COMPACT or /sobjects/<EventName>/eventSchema; Pub/Sub API GetSchema RPC.
- Signature verification: NOT STATED IN DOCS (authenticated subscription over TLS; no payload signature described in pages read).
- Delivery and retry: ordered per committed transaction; 72 h retention; replay by Replay ID; delivery allocation limits (section 5). Retry rules for a failed subscriber: NOT STATED beyond replay.
- Platform events (custom events): separate feature, HourlyPublishedPlatformEvents limit in /limits. Details NOT READ.

## 8. Errors

Source: REST errorcodes.htm.

- Shape: JSON array of objects: [{"fields":["Id"],"message":"Account ID: id value of incorrect type: 001900K0001pPuOAAU","errorCode":"MALFORMED_ID"}] and [{"message":"The requested resource does not exist","errorCode":"NOT_FOUND"}]. Body "usually" contains HTTP code, message, and the field or object. Extended error codes: see Core Data Types in the SOAP API guide (NOT READ).
- Status codes: 200 OK (GET, HEAD, some PATCH); 201 Created (POST); 204 No Content (DELETE, some PATCH); 300 external ID matches more than one record (body lists matches); 304 not modified (If-Modified-Since); 400 bad request; 401 expired/invalid token; 403 refused/permissions, or REQUEST_LIMIT_EXCEEDED; 404 not found (check URI and sharing); 405 method not allowed; 409 conflict with resource state; 410 retired resource/API version; 412 precondition failed (for example If-Unmodified-Since); 414 URI over 16,384 bytes; 415 unsupported media type; 420 Salesforce Edge has no routing info for host; 428 request not conditional (add If-Match etc.); 431 headers too long; 500 internal error; 502 edge cannot reach instance; 503 server unavailable or overloaded.
- Named error codes seen across docs: MALFORMED_ID, NOT_FOUND, MALFORMED_QUERY, REQUEST_LIMIT_EXCEEDED, QUERY_TIMEOUT, API_DISABLED_FOR_ORG, EXCEEDED_ID_LIMIT, NUMBER_OUTSIDE_VALID_RANGE, QUERY_TOO_COMPLICATED.
- Validation and duplicate error codes (for example FIELD_CUSTOM_VALIDATION_EXCEPTION, DUPLICATES_DETECTED, INSUFFICIENT_ACCESS_OR_READONLY): NOT STATED IN DOCS pages read (listed in the SOAP guide Core Data Types, NOT READ).

## 9. Data conventions

- Id format: 15 characters (case sensitive) or 18 characters (case insensitive). Source: https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/field_types.htm (ID field type). Examples in docs show 15 and 18 character values (001900K0001pPuOAAU is 18 characters; 003RO0000035WQgYAM is 18). Object key prefixes (001 account, 003 contact, 006 opportunity) not stated in pages read.
- Money: field type "currency" (decimal). Multi-currency: field CurrencyIsoCode "Available only for organizations with the multicurrency feature enabled. Contains the ISO code for any currency allowed by the organization." (Opportunity, Account contact relation, etc.). CurrencyType object exists (calls: create, describe, getUpdated, query, retrieve, search, update). SOQL convertCurrency() exists. Source: OBJ opportunity, currencytype; SOQL TOC.
- Date: yyyy-MM-dd; "Specifying an offset for date is not supported." DateTime: yyyy-MM-ddTHH:mm:ss.SSS+/-HH:mm or yyyy-MM-ddTHH:mm:ss.SSSZ (UTC). Example 2002-10-10T12:00:00+05:00 is 2002-10-10T07:00:00Z. Source: REST intro_valid_date_formats.htm.
- Task.ActivityDate: "always set to midnight in the Coordinated Universal Time (UTC) time zone". Event.EndDateTime: "The time portion ... is always transferred in the Coordinated Universal Time (UTC) time zone". User.TimeZoneSidKey: "the API doesn't use a User time zone" for values. Source: OBJ task, event, user.
- Optimistic concurrency: Conditional Request Headers (If-Match, If-None-Match, If-Modified-Since, If-Unmodified-Since); 412 when precondition fails; 428 when a conditional header is required. Whether records return an ETag and If-Match works on record PATCH: NOT STATED IN DOCS pages read (headers.htm gives summary only). Metadata describe supports If-Modified-Since (304). Source: REST headers.htm, errorcodes.htm, resources_sobject_describe.htm.
- Upsert by external ID: PATCH /services/data/vXX.X/sobjects/{Object}/{ExternalIdField}/{value}; creates or updates; same path supports GET and DELETE; POST creates. If the external ID matches multiple records: HTTP 300 with matching records. Also in Bulk API 2.0 upsert. Source: REST resources_sobject_upsert.htm, dome_upsert.htm. Fields with idLookup property (for example Contact.Email, Lead.Email, Opportunity.Name, Product2.Name) are marked "idLookup" in OBJ pages.
- Duplicate detection: "Duplicate Rule Header: Configure options for duplicate rules. Salesforce uses duplicate rules to see if the record that is being created, updated, or upserted is a duplicate of an existing record. Duplicate rules are part of Duplicate Management." Default behavior and error shape: NOT STATED IN DOCS pages read. Source: REST headers.htm.
- Assignment rules: Assignment Rule header applies when creating or updating Accounts, Cases, or Leads; "If the header is not provided with a request, REST API defaults to using the active assignment rules." Source: REST headers.htm.
- Audit fields: set on import only with the "Set Audit Fields upon Record Creation" permission (Lead and Opportunity usage notes). Source: OBJ lead, opportunity.
- Relationship fields in records: nested objects, for example records[].attributes {type, url}. Source: REST resources_query.htm.
- Relationship traversal URLs: /sobjects/{Object}/{id}/{relationshipFieldName} (REST 36.0+); update and delete only child-to-parent. Source: REST resources_sobject_relationships.htm.

## 10. Metadata and custom fields

- Describe Global: GET /services/data/vXX.X/sobjects/ lists objects (resources_describeGlobal.htm). Basic info: GET /sobjects/{sObject}/. Describe: GET /sobjects/{sObject}/describe/ returns "fields, URLs, and child relationships"; supports If-Modified-Since / If-Unmodified-Since (304). Source: REST resources_sobject_describe.htm.
- Picklist values: obtained from describe ("To obtain a list of valid values, call describeSObjects()", OBJ task Status, product2 Family). Lead statuses and opportunity stages are also queryable as objects LeadStatus and OpportunityStage (section 11).
- Layouts and record types: REST sObject Layouts, Named Layouts, Compact Layouts, RecordType object. Source: REST TOC; OBJ recordtype page fetched.
- Custom objects and fields: name suffix __c (examples customExtIdField__c, Line_Item__c, LineItemExtID__c); change events for custom objects /data/Employee__ChangeEvent. Source: REST dome_upsert.htm; CDC cdc_subscribe_channels.htm.
- Custom field types: the field type vocabulary shown in OBJ pages: string, textarea, picklist, multipicklist, combobox, boolean, int, double, currency, percent, date, dateTime, email, phone, url, reference, base64, address (compound), JunctionIdList. Full custom-field type list and limits per object: NOT READ.
- Custom field values appear as top-level properties of the record JSON with __c names (follows from the examples); explicit statement: NOT STATED IN DOCS pages read.
- Metadata creation of fields: through Metadata API / Tooling API (CDC page references Tooling API PlatformEventChannelMember). Details NOT READ.
- Record counts per object: /limits/recordCount (section 6).
- OpenAPI: "Generating an OpenAPI 3.0 Document for sObjects REST API (Beta)" exists in the REST guide (openapi_beta.htm, listed in TOC; not opened).

## 11. Objects

Common: every object page lists "Supported Calls" in SOAP names; REST maps create = POST /sobjects/{Obj}, retrieve = GET /sobjects/{Obj}/{id}, update = PATCH, delete = DELETE, query via /query, getDeleted/getUpdated via /deleted and /updated, upsert via external ID PATCH, undelete and merge via SOAP (REST merge/undelete mapping: NOT STATED in pages read). Standard fields (Id, CreatedDate, LastModifiedDate, SystemModstamp, IsDeleted, CreatedById) are not listed in the object pages as fetched (they are system fields); getUpdated doc confirms SystemModstamp and LastModifiedDate exist. Source for all rows: OBJ sforce_api_objects_<object>.htm (https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_<object>.htm).

### a. Users and owners (and teams)

- User: endpoint /sobjects/User. Calls: create, describeLayout, describeSObjects, getDeleted, getUpdated, query, retrieve, search, update, upsert. No delete, no merge.
- Fields: Username (string, required, idLookup, "in the form of an email address"), Email (email, idLookup), FirstName, LastName, IsActive (boolean; "has access to log in"), ProfileId (reference, required), UserRoleId (reference), ManagerId (reference), UserType (picklist), TimeZoneSidKey (picklist, restricted).
- Owner: every record has OwnerId (reference to User; on Task/Event also to Group queues/calendars; Lead owner can be a Group (queue); Lead OwnerId "polymorphic").
- Teams: AccountTeamMember (create, delete, query, retrieve ...; AccountId, UserId, TeamMemberRole picklist), OpportunityTeamMember (create, delete, describeLayout, getDeleted, getUpdated, query, retrieve ...). Group object (queues) exists (sforce_api_objects_group.htm). UserRole object for roles.
- Deleting users: not supported (no delete call); deactivate via IsActive.
- Name is FirstName and LastName together, read only. TimeZoneSidKey values name a region and a key city (America/Los_Angeles). Source: https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_user.htm.
- Organization.TimeZoneSidKey is the org's default time zone. The Organization object has no currency field; CurrencyType "is not available in single-currency organizations". Source: https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_organization.htm, sforce_api_objects_currencytype.htm.
- SystemModstamp changes when a user or an automated process changes a record, but "in certain cases, SystemModstamp doesn't capture every field change". Source: https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm.
- Answers write a dateTime with an offset without a colon: 2013-05-08T21:20:00.000+0000. Source: https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_get_updated.htm. A SOQL WHERE dateTime has whole seconds and Z or an offset: 1999-01-01T23:01:01Z. Source: https://developer.salesforce.com/docs/atlas.en-us.soql_sosl.meta/soql_sosl/sforce_api_calls_soql_select_dateformats.htm.
- Get one record: GET /services/data/vXX.X/sobjects/{Object}/{id}?fields=<comma list>. Source: https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/resources_sobject_retrieve_get.htm.

### b. Companies / accounts: Account

- Endpoint /sobjects/Account. Calls: create, delete, describeLayout, describeSObjects, getDeleted, getUpdated, merge, query, retrieve, search, undelete, update, upsert.
- Fields: Name (string 255, required), OwnerId (reference User, defaulted to API user), ParentId (reference Account, self lookup), Type (picklist), Industry (picklist), AnnualRevenue (currency), NumberOfEmployees (int), Website (url), Phone (phone), Billing* / Shipping* address fields (string; BillingAddress compound read-only), MasterRecordId (reference), IsPersonAccount (boolean, only with Person Accounts), CurrencyIsoCode (multicurrency orgs).
- Person Accounts: an Account with a Person Account record type is both account and contact ("Name ... concatenation of the FirstName, MiddleName ..."). Lead with null Company converts to a person account when person accounts are enabled (OBJ lead Company).
- Merge: up to 3 records per merge request including master, 200 merge requests per SOAP call; external ID fields cannot be used with merge. Source: LIM (SOAP table).
- Field lengths: Website 255, Industry 40, Phone 40, BillingCity 40, BillingState 80, BillingPostalCode 20, BillingCountry 80; NumberOfEmployees up to 8 digits. Source: OBJ sforce_api_objects_account.htm.
- Create: POST /sobjects/Account/ with a JSON body of fields; answer {"id":"001D000000IqhSLIAZ","errors":[],"success":true}. Source: REST dome_sobject_create.htm.
- Update: PATCH /sobjects/Account/{id}; "none returned" in the body. Delete: DELETE /sobjects/Account/{id}; "None returned". Source: REST dome_update_fields.htm, dome_delete_record.htm.
- Get: GET /sobjects/Account/{id}?fields=Name,... returns the named fields. Source: REST resources_sobject_retrieve_get.htm.
- Describe: a field's `length` is "the maximum size of the field in Unicode characters (not bytes) or 255, whichever is less". Source: SOAP API sforce_api_calls_describesobjects_describesobjectresult.htm.

### c. Contacts: Contact

- Endpoint /sobjects/Contact. Calls: create, delete, describeLayout, describeSObjects, getDeleted, getUpdated, merge, query, retrieve, search, undelete, update, upsert.
- Fields: AccountId (reference Account; the primary account), FirstName (40), LastName (80, required), Email (email, idLookup), Phone, Title, Department, OwnerId (reference), ReportsToId (reference Contact), HasOptedOutOfEmail (boolean), IsDeleted, MasterRecordId, mailing address fields.
- Created or updated also by convertLead.
- Checked on OBJ sforce_api_objects_contact.htm (262.0): Name is "Concatenation of FirstName, MiddleName, LastName, and Suffix up to 203 characters" and has no Create or Update property; LastName has no Nillable property ("Required"); OwnerId is "Defaulted on create" and not Nillable; Birthdate is a date; phone fields Phone, MobilePhone, HomePhone, OtherPhone, Fax (label Business Fax), AssistantPhone; address fields Mailing* and Other* (Street is a textarea; City, State, PostalCode, Country strings; CountryCode and StateCode picklists; MailingAddress and OtherAddress are compound and read only).
- Checked on OBJ sforce_api_objects_lead.htm (262.0): LastName is required; Company is a string marked "Required"; Name is read only; Status is a picklist, defaulted on create and not nillable; OwnerId is polymorphic (relationship name Owner), defaulted on create; IsConverted is a boolean set on create only; ConvertedDate is a date; ConvertedAccountId, ConvertedContactId and ConvertedOpportunityId are read only; phone fields Phone, MobilePhone, Fax; the address fields have no prefix (Street, City, State, PostalCode, Country, CountryCode, and the compound Address).
- Checked on OBJ sforce_api_objects_name.htm (262.0): Type is "A list of the types of sObject that can be an owner of this object", a restricted picklist.
- Checked on OBJ sforce_api_objects_opportunity.htm (262.0): Name is required, at most 120 characters; StageName is a required picklist; CloseDate is a required date; Amount is currency, and "Any attempt to update this field, if the record has products, will be ignored"; Probability is a percent, defaulted on create; IsClosed and IsWon are "Directly controlled by StageName" and cannot be set; HasOpportunityLineItem is a read-only boolean; AccountId references Account; OwnerId references User; LeadSource is a picklist; ContactId is read only, the primary contact role's contact.
- Checked on OBJ sforce_api_objects_opportunitystage.htm (262.0): calls describeSObjects, query and retrieve; ApiName "Uniquely identifies a picklist value so it can be retrieved without using an id or master label"; MasterLabel, DefaultProbability, IsActive, IsClosed, IsWon; SortOrder is "not guaranteed to be sequential"; an opportunity is won based on its StageName value and the stage's IsWon.
- Checked on OBJ sforce_api_objects_opportunitycontactrole.htm (262.0): OpportunityId, ContactId, IsPrimary (one primary contact role per opportunity), Role.
- Checked on SOQL sforce_api_calls_soql_relationships_query_using.htm and sforce_api_calls_soql_relationships_understanding.htm (262.0): a parent-to-child subquery names the child relationship, which for a standard object is the plural of the child object's name (hence OpportunityContactRoles). The REST shape of an empty subquery, and whether a long one pages, are not stated.
- Checked on SOQL sforce_api_calls_soql_relationships_and_polymorph_keys.htm (262.0): a polymorphic relationship field can be filtered and read by type, as in `WHERE Owner.Type = 'User'`.
- Checked on OBJ sforce_api_objects_task.htm (262.0): ActivityDate is a date, the due date, and cannot be set on a recurring task; CompletedDateTime is a read-only dateTime set when the task is saved closed; Description is a textarea; Subject is a combobox of 255 characters; IsClosed is set by the status only; Priority is required (default Normal) and IsHighPriority derives from it; Status is required (default "Not Started"), its values read from TaskStatus; TaskSubtype is a nillable restricted picklist (Task, Email, LinkedIn, ListEmail, Cadence, Call) that cannot be updated; WhoId is a Contact or Lead; WhatId is one of a list of objects that includes Account and Opportunity; OwnerId is a User or a queue; TaskWhoIds is for Shared Activities.
- Checked on OBJ sforce_api_objects_taskstatus.htm and sforce_api_objects_taskpriority.htm (262.0): TaskStatus supports query, with ApiName, IsClosed, IsDefault, MasterLabel and SortOrder; TaskPriority lists the priority values with IsHighPriority.
- Checked on SOQL sforce_api_calls_soql_select_comparisonoperators.htm and the "null in WHERE" guide page (262.0): `= null` and `!= null` test for null; neither page says whether `!= 'Call'` matches a row whose value is null.
- Checked on OBJ sforce_api_objects_task.htm (262.0), for calls: CallDisposition is a string of 255 characters, the result of the call; CallDurationInSeconds is an int; CallObject is a string, the name of a call center; CallType is a nillable restricted picklist of Inbound, Internal and Outbound; all four can be created and updated; the page says the task fields related to calls are exclusive to Salesforce CRM Call Center.

### d. Leads: Lead (separate object)

- Endpoint /sobjects/Lead. Calls: create, delete, describeLayout, describeSObjects, getDeleted, getUpdated, merge, query, retrieve, search, undelete, update, upsert.
- Fields: FirstName, LastName (required), Company (required), Email (email, idLookup), Status (picklist; values defined in the LeadStatus object), LeadSource, Rating, OwnerId (polymorphic User/Group), IsConverted (boolean), ConvertedAccountId, ConvertedContactId, ConvertedOpportunityId (references), ConvertedDate (date), MasterRecordId.
- LeadStatus object: calls describeSObjects, query, retrieve. Fields: ApiName, MasterLabel, IsConverted, IsDefault, SortOrder.
- Conversion: via the convertLead() call (SOAP API) or UI. "After a lead has been converted, it's read only. However, you can query converted lead records. Only users with the View and Edit Converted Leads permission can update converted lead records." Source: OBJ lead usage. A REST convertLead endpoint: NOT STATED IN DOCS (pages read: OBJ lead, REST TOC lists no lead conversion resource; invocable actions resource exists but not read).
- Assignment rules apply on create/update (AssignmentRuleHeader assignmentRuleId or useDefaultRule).

### e. Deals: Opportunity, pipelines and stages

- Endpoint /sobjects/Opportunity. Calls: create, delete, describeLayout, describeSObjects, getDeleted, getUpdated, query, retrieve, search, undelete, update, upsert. NO merge.
- Fields: Name (string 120, required, idLookup), AccountId (reference), StageName (picklist, required), CloseDate (date, required), Amount (currency; "For opportunities with products, the amount is the sum of the related products ... Any attempt to update this field, if the record has products, will be ignored."), Probability (percent; "implied, but not directly controlled, by the StageName field"; can be overridden), ForecastCategory (restricted picklist, implied by stage), IsClosed (boolean, read only, derived from StageName), IsWon (boolean, read only, derived from StageName), ExpectedRevenue (currency, read only = Amount x Probability), OwnerId (reference User), Pricebook2Id (reference), CurrencyIsoCode (multicurrency), Type, LeadSource, NextStep (255), RecordTypeId, ContactId (read only, derived from primary contact role).
- Stages: object OpportunityStage (calls: describeSObjects, query, retrieve only). Fields: ApiName, MasterLabel, IsActive, IsClosed, IsWon, ForecastCategory, SortOrder, DefaultProbability (percent). "Multiple opportunity stage values can represent a closed opportunity." Query it to read stages and default probabilities.
- Pipelines: Salesforce has no pipeline object in the pages read. Sales processes and stages per record type: via RecordType and describe (picklist values by record type); the term "pipeline" does not appear in the Opportunity page. Sales processes mapping: NOT STATED IN DOCS pages read (Opportunity and OpportunityStage pages).
- Won and lost: IsClosed = true and IsWon = true for won; IsClosed = true and IsWon = false for lost. Lost reason field: NOT STATED IN DOCS (no standard field in pages read).
- Other: OpportunityCompetitor, Partner objects exist.

### f. Activities

- Task: /sobjects/Task. Calls: create, delete, describeLayout, describeSObjects, getDeleted, getUpdated, query, retrieve, search, undelete, update, upsert. Fields: Subject (combobox 255), Status (picklist, required, default "Not Started"), Priority (picklist, required, default "Normal"), ActivityDate (date, due date, UTC midnight), WhoId (reference, polymorphic: Contact or Lead), WhatId (reference, polymorphic: Account, Opportunity, Campaign, Case, custom objects), OwnerId (User or queue Group), TaskSubtype (picklist, not updatable: for example Task, Email, Call), CallType (Inbound, Internal, Outbound), IsClosed (derived from Status), Description (textarea), CompletedDateTime (dateTime, read only).
- Event (meetings): /sobjects/Event. Same calls as Task. Fields: Subject, StartDateTime, EndDateTime (dateTime, UTC), DurationInMinutes (int), IsAllDayEvent (boolean), IsRecurrence (boolean), EventSubtype (picklist, not updatable), WhoId (polymorphic Contact/Lead), WhatId (polymorphic), OwnerId (User or public calendar). Event WhoIds multiple allowed (EventWhoIds JunctionIdList).
- Calls: recorded as Task with TaskSubtype/CallType (no separate Call object in pages read).
- EmailMessage: /sobjects/EmailMessage. Calls: create, delete, describeLayout, describeSObjects, getDeleted, getUpdated, query, retrieve, search, undelete, update, upsert. Fields: Subject, FromAddress (email), ToAddress (string), TextBody, HtmlBody, RelatedToId (polymorphic non-human record), ParentId (Case), Status (mostly read only; New to Read), Incoming (boolean), MessageDate (dateTime). Enhanced Email / sync behavior: NOT READ.
- Note (classic): /sobjects/Note. Calls: create, delete, describeLayout, describeSObjects, getDeleted, getUpdated, query ... Fields: Title (string), Body (textarea, "Limited to 32 KB"), ParentId (polymorphic, required), OwnerId. Newer notes are ContentNote in the Files system (ContentVersion/ContentDocument; not separately fetched).
- Link to records: WhoId (person) and WhatId (non-person) on Task and Event; RelatedToId on EmailMessage; ParentId on Note and Attachment; ContentDocumentLink for Files. Archived tasks and events are returned by QueryAll.

### g. Products, price books, line items

- Product2: /sobjects/Product2. Calls: create, delete, describeLayout, describeSObjects, getDeleted, getUpdated, query, retrieve, search, undelete, update, upsert. Fields: Name (required, idLookup), ProductCode, IsActive, Family (picklist).
- Pricebook2: /sobjects/Pricebook2. Same calls plus search/undelete. Fields: Name (required; read-only for the standard price book), IsActive, IsStandard ("Every org has one standard price book").
- PricebookEntry: /sobjects/PricebookEntry. Calls: create, delete, describeLayout, describeSObjects, getDeleted, getUpdated, query, retrieve, update, upsert. Fields: Pricebook2Id (required, not changeable after create), Product2Id (required), UnitPrice (currency, only when UseStandardPrice false), IsActive, UseStandardPrice (boolean). "you can never delete PricebookEntry records, your client application can set [IsActive] false" (OBJ pricebookentry; the Calls list shows delete, the Usage text says deletion is not possible: quote as stated, conflict noted).
- OpportunityLineItem: /sobjects/OpportunityLineItem. Calls: create, delete, describeLayout, describeSObjects, getDeleted, getUpdated, query, retrieve, update, upsert. Fields: OpportunityId (required, not updatable), PricebookEntryId (required; Product2Id is read only), Quantity (double), UnitPrice (currency), TotalPrice (currency; "available only for backward compatibility"), ListPrice (currency, read only; the PricebookEntry price), Discount (percent). Schedules: Product Schedules resource (resources_opportunitylineitemschedules.htm, not opened).
- Quotes: Opportunity "can also sync this object with a child Quote" (OBJ opportunity); Quote not read.

### h. Associations and relationships

- Contact to account: Contact.AccountId lookup (one primary account). Additional accounts: AccountContactRelation (REST: /sobjects/AccountContactRelation; calls create, delete, describeLayout, describeSObjects, getDeleted, getUpdated, query, retrieve, update, upsert; fields AccountId, ContactId (cannot be modified on update), IsDirect (boolean, true for the contact's primary account), Roles (multipicklist), IsActive, StartDate/EndDate). Available API 37.0+. This makes contact-account many to many. Supports person accounts.
- Opportunity to account: Opportunity.AccountId (single lookup).
- Opportunity to contacts: OpportunityContactRole (calls create, delete, describeLayout, describeSObjects, getDeleted, getUpdated, query ...). Fields: ContactId (required), OpportunityId (required, not updatable), Role (picklist), IsPrimary (boolean; "Each Opportunity has only one primary contact"). Many to many via this junction. Opportunity.ContactId is read only and derived from the primary role.
- Lead to converted records: Lead.ConvertedAccountId/ContactId/OpportunityId.
- Activity to records: WhoId and WhatId polymorphic lookups (section 11f).
- Account hierarchy: Account.ParentId; contact hierarchy Contact.ReportsToId.
- Traversal in REST: /sobjects/{Obj}/{id}/{relationship}; in SOQL: child-to-parent dot paths (max 5 levels) and parent-to-child subqueries (max 20 per query, 5 levels in API 58.0+). Source: REST resources_sobject_relationships.htm; LIM soslsoql.

### i. Files and attachments

- Files (current): ContentVersion (create, describeLayout, describeSObjects, query, retrieve, search, update, upsert; no delete). Fields: Title (idLookup), PathOnClient (include extension), VersionData (base64, up to 2 GB documents per ContentSize note: "for documents smaller than 2 GB"; in API 66.0+ use ContentSizeLong), ContentDocumentId, FileExtension. ContentDocument (delete, query, retrieve, search, undelete, update). ContentDocumentLink (create, delete, query, retrieve, update, upsert): ContentDocumentId, LinkedEntityId (reference to record, user, group or library), ShareType (picklist), Visibility (AllUsers etc.).
- Attachment (classic): /sobjects/Attachment. Calls: create, delete, describeSObjects, getDeleted, getUpdated, query, retrieve, search, undelete, update, upsert. Fields: Name (255), Body (base64, required), BodyLength, ParentId (required; Account, Contact, Lead, Opportunity etc.), ContentType. "The create call restricts these files to a maximum size of 25 MB."
- Blob download: sObject Blob Get /sobjects/{Obj}/{id}/{blobField} (REST resources_sobject_blob_retrieve.htm); insert/update blob via multipart (dome_sobject_insert_update_blob.htm, not opened). Max REST multipart upload size for files over 25 MB uses ContentVersion: NOT STATED IN pages read.

## 12. Known gaps and quirks

- Lead conversion: object page says convertLead() call; no REST resource named in the REST TOC. See 11d.
- Opportunity has no merge call; Account, Contact, Lead have merge (max 3 records per merge).
- User has no delete call; ContentVersion has no delete; OpportunityStage and LeadStatus are read only.
- getDeleted limits: 15 days, delete log purge every two hours above a size limit, 600,000 IDs. getUpdated: 30 days, 600,000 IDs. Both use minutes (seconds ignored) and UTC.
- Change events: 72 hours retention; unchanged fields omitted; IsDeleted and SystemModstamp not in events; gap and overflow events can replace normal events; messages over 1 MB replaced by gap events.
- Retired API versions 7.0 to 30.0 return 410 GONE; versions 31.0 to 66.0 supported as of this page.
- Connected app creation restricted since Spring '26 in favor of external client apps (section 3).
- Opportunity: Amount ignored on update when line items exist; Probability and ForecastCategory implied by StageName; IsClosed and IsWon derived.
- Task.ActivityDate is UTC midnight; do not use its time.
- Record count resource is a cached snapshot.
- Query More Results: nextRecordsUrl path contains "query" even for QueryAll continuation.
- Overage tolerance beyond daily API limit exists but is not guaranteed, and does not apply to Developer Edition or sandboxes.
- Regional data centers / instance hosts: NOT STATED IN DOCS pages read.

## 13. Official SDKs

Salesforce publishes the guides above; client-library information read from GitHub API and npm (public metadata) on 2026-12-13:

- jsforce (JavaScript/TypeScript, Node.js and browser): https://github.com/jsforce/jsforce, MIT, latest release 3.13.4 published 2026-11-22, repo pushed 2026-12-08, not archived. Owner is the community org "jsforce", NOT a Salesforce-owned org; its official status is NOT STATED IN DOCS read here (the REST guide does not mention it).
- @salesforce/core (forcedotcom/sfdx-core, TypeScript, library behind the Salesforce CLI): https://github.com/forcedotcom/sfdx-core, Apache-2.0, release 9.8.0 published 2026-12-11. It is a CLI/org tooling library; API client features in it were not reviewed.
- Salesforce CLI (sf): https://github.com/salesforcecli/cli, Apache-2.0, release 2.163.1 published 2026-12-11.
- Mobile SDK iOS: https://github.com/forcedotcom/SalesforceMobileSDK-iOS (license reported NOASSERTION), pushed 2026-12-11.
- WSC (Java Web Service Connector, SOAP): https://github.com/forcedotcom/wsc, license NOASSERTION, pushed 2026-08-05.
- Pub/Sub API: gRPC based; sample repo https://github.com/forcedotcom/pub-sub-api returned Not Found; the repo https://github.com/developerforce/pub-sub-api was not checked. NOT READ.
- Official TypeScript/JavaScript REST data client from Salesforce: NOT STATED IN DOCS pages read.

## 14. Sources (every URL read)

- https://developer.salesforce.com/docs/get_document/atlas.en-us.api_rest.meta (TOC, version)
- https://developer.salesforce.com/docs/get_document/atlas.en-us.change_data_capture.meta, ...api_asynch.meta, ...soql_sosl.meta (TOCs)
- REST pages: intro_rest_compatible_editions, intro_oauth_and_connected_apps, errorcodes, headers, intro_valid_date_formats, api_rest_eol, quickstart_dev_org, resources_limits, resources_getdeleted, resources_getupdated, resources_sobject_upsert, resources_query, resources_queryall, resources_composite_composite, resources_composite_sobjects_collections, resources_composite_batch, resources_sobject_describe, resources_sobject_relationships, resources_record_count, resources_describeGlobal, resources_sobject_basic_info, resources_sobject_blob_retrieve, requests_composite, requests_composite_batch, dome_upsert, dome_query, dome_sobject_create, dome_update_fields, dome_sobject_describe, using_resources_working_with_records (all https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/<page>.htm)
- OBJ pages: sforce_api_objects_ account, contact, lead, opportunity, task, event, user, opportunitystage, product2, pricebook2, pricebookentry, opportunitylineitem, opportunitycontactrole, accountcontactrelation, contentdocument, contentversion, contentdocumentlink, attachment, note, emailmessage, accountteammember, opportunityteammember, leadstatus, recordtype, opportunitycompetitor, partner, currencytype, group, campaign (https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/<name>.htm)
- LIM: salesforce_app_limits_platform_api, salesforce_app_limits_platform_bulkapi, salesforce_app_limits_platform_soslsoql, salesforce_app_limits_platform_apicalls
- CDC: cdc_intro, cdc_message_structure, cdc_object_support, cdc_subscribe_channels, cdc_allocations, cdc_subscribe, cdc_other_events, cdc_considerations, cdc_subscribe_merged_events, cdc_security_considerations, cdc_standard_objects
- BULK: bulk_api_2_0, bulk_api_2_0_ingest, query_bulk_api_2_0, bulk_common_limits, how_requests_are_processed
- SOQL: sforce_api_calls_soql_select, sforce_api_calls_soql_limits, sforce_api_calls_soql_select_offset, sforce_api_calls_soql_select_limit, sforce_api_calls_soql_changing_batch_size, sforce_api_calls_soql_consider_cur_data
- https://login.salesforce.com/.well-known/openid-configuration
- https://api.github.com/repos/{jsforce/jsforce, forcedotcom/sfdx-core, salesforcecli/cli, forcedotcom/SalesforceMobileSDK-iOS, forcedotcom/wsc, forcedotcom/salesforcedx-vscode} and releases/latest; https://registry.npmjs.org/jsforce/latest
- Attempted but not readable (JavaScript-rendered, browser tool locked): https://help.salesforce.com/s/articleView?id=xcloud.remoteaccess_oauth_web_server_flow.htm (NOT READ)
