import { type FieldDefinition, Instant, type JsonObject, LeadConvert, RemoteId } from '@gimble/server';
import { Credentials, type FieldCache, type Outcome, TenantSettings, UsageError } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { authFor } from '../../src/auth.js';
import { companies } from '../../src/company.js';
import { contacts } from '../../src/contact.js';
import { deals } from '../../src/deal.js';
import { fields } from '../../src/fields.js';
import { zohoCrm } from '../../src/index.js';
import { convertLead } from '../../src/lead-convert.js';
import { meetings } from '../../src/meeting.js';
import { notes } from '../../src/note.js';
import { Options } from '../../src/options.js';
import { pipelines } from '../../src/pipeline.js';
import { tasks } from '../../src/task.js';
import { users } from '../../src/user.js';
import { authContext, callContext, fakeHttp } from './http.js';

const id = RemoteId.parse('3652397000000649013');
const strange = RemoteId.parse('../org');
const since = Instant.parse('2026-01-31T00:00:00.000Z');
const cacheOf = (definitions: Outcome<readonly FieldDefinition[]>): FieldCache => ({
  definitions: async () => definitions,
  settings: async () => ({ ok: true, value: TenantSettings.parse({}) }),
});
const noSettings: FieldCache = {
  definitions: async () => ({ ok: true, value: [] }),
  settings: async () => ({ ok: false, error: { code: 'unavailable', message: 'down', retryable: true } }),
};
interface Ended {
  readonly ok: boolean;
  readonly error?: { readonly code: string };
}
const codeOf = (got: Ended | undefined) => (got?.ok === true ? 'ok' : got?.error?.code);
const convertInput = (deal: JsonObject) =>
  LeadConvert.parse({
    contact: { mode: 'create' },
    company: { mode: 'create' },
    deal: { name: 'First order', closeDate: '2026-03-01', ...deal },
  });

describe('options', () => {
  it('refuses options without a client secret, or with a data center that does not exist', () => {
    expect(() => zohoCrm.configure({ clientId: 'client-1' })).toThrow(UsageError);
    expect(() => zohoCrm.configure({ clientId: 'client-1', clientSecret: 's', dataCenter: 'xx' })).toThrow(
      /dataCenter/,
    );
  });
});

describe('an id that is not one of the vendor', () => {
  it('is not found, and never becomes part of a path', async () => {
    const { http, sent } = fakeHttp([]);
    const ctx = callContext(http);
    const edit = { changes: {}, options: {} };
    const got = [
      await companies.get?.(ctx, strange, {}),
      await companies.update?.(ctx, strange, edit),
      await companies.delete?.(ctx, strange, {}),
      await tasks.update(ctx, strange, edit),
      await meetings.get(ctx, strange, {}),
      await notes.get(ctx, strange),
      await notes.update(ctx, strange, edit),
      await notes.delete(ctx, strange),
      await users.get?.(ctx, strange, {}),
      await convertLead(ctx, strange, convertInput({})),
    ];
    expect(got.map(codeOf)).toEqual(got.map(() => 'not_found'));
    expect(sent).toEqual([]);
  });
});

describe('a cursor from elsewhere', () => {
  it('is refused before any request', async () => {
    const { http, sent } = fakeHttp([]);
    const ctx = callContext(http);
    const cursor = '1&type=x';
    const got = [
      await users.list?.(ctx, { cursor }),
      await notes.list(ctx, { cursor }),
      await companies.listDeleted?.(ctx, { since, cursor }),
      await contacts.search?.(ctx, { field: 'phone', value: '5550100', cursor }),
    ];
    expect(got.map(codeOf)).toEqual(got.map(() => 'validation_failed'));
    expect(sent).toEqual([]);
  });

  it('repeats when the account answers every page with the first one, so that the walk stops', async () => {
    const page = { data: [{ id }], info: { page: 1, more_records: true } };
    const { http } = fakeHttp([page]);
    const got = await notes.list(callContext(http), { cursor: '2' });
    expect(got.ok && got.value.nextCursor).toBe('2');
  });
});

describe('an answer Gimble cannot read', () => {
  const refresh = { kind: 'oauth', accessToken: 'a', refreshToken: 'r' };
  const attributes = { apiDomain: 'https://www.zohoapis.eu', accountsServer: 'https://accounts.zoho.eu' };
  const auth = authFor(Options.parse({ clientId: 'client-1', clientSecret: 'secret-1' }));

  it('fails the read of a record or a list instead of giving a wrong one', async () => {
    const { http } = fakeHttp([]);
    const ctx = callContext(http);
    const got = [
      await users.list?.(ctx, {}),
      await users.get?.(ctx, id, {}),
      await companies.list?.(ctx, {}),
      await companies.get?.(ctx, id, {}),
      await companies.listDeleted?.(ctx, { since }),
      await notes.list(ctx, {}),
      await notes.get(ctx, id),
    ];
    expect(got.map(codeOf)).toEqual(got.map(() => 'response_invalid'));
  });

  it('fails a search', async () => {
    const { http } = fakeHttp([]);
    const ctx = callContext(http);
    const got = [
      await contacts.search?.(ctx, { field: 'phone', value: '5550100' }),
      await contacts.search?.(ctx, { field: 'email', value: 'ada@example.test' }),
    ];
    expect(got.map(codeOf)).toEqual(['response_invalid', 'response_invalid']);
  });

  it('fails what needs the stages, the fields, the settings or a token', async () => {
    const { http } = fakeHttp([]);
    const ctx = callContext(http);
    const got = [
      await pipelines.list?.(ctx, {}),
      await pipelines.get?.(ctx, id, {}),
      await deals.get(ctx, id, {}),
      await convertLead(ctx, id, convertInput({ stageId: 'Won' })),
      await fields.list(ctx, 'company', undefined),
      await fields.settings(ctx),
      await auth.refresh?.(authContext(http), Credentials.parse({ ...refresh, attributes })),
    ];
    expect(got.map(codeOf)).toEqual(got.map(() => 'response_invalid'));
  });

  it('passes on what went wrong while the fields or settings were read', async () => {
    const { http, sent } = fakeHttp([]);
    const down = cacheOf({ ok: false, error: { code: 'unavailable', message: 'down', retryable: true } });
    const got = [
      await companies.list?.(callContext(http, down), {}),
      await companies.get?.(callContext(http, down), id, {}),
      await companies.create?.(callContext(http, down), { name: 'Example Co' }),
      await contacts.search?.(callContext(http, down), { field: 'phone', value: '5550100' }),
      await contacts.search?.(callContext(http, down), { field: 'email', value: 'ada@example.test' }),
      await companies.list?.(callContext(http, noSettings), {}),
    ];
    expect(got.map(codeOf)).toEqual(got.map(() => 'unavailable'));
    expect(sent).toEqual([]);
  });

  it('gives an empty page when the account has nothing to give', async () => {
    const { http } = fakeHttp([null, null, null, null, null]);
    const ctx = callContext(http);
    const got = [
      await users.list?.(ctx, {}),
      await companies.list?.(ctx, {}),
      await companies.listDeleted?.(ctx, { since }),
      await contacts.search?.(ctx, { field: 'phone', value: '5550100' }),
      await notes.list(ctx, {}),
    ];
    expect(got).toEqual(got.map(() => ({ ok: true, value: { items: [] } })));
  });

  it('asks for a new sign-in when there is no refresh token, and has nothing to revoke', async () => {
    const { http, sent } = fakeHttp([]);
    const spent = Credentials.parse({ kind: 'oauth', accessToken: 'a', attributes });
    expect(codeOf(await auth.refresh?.(authContext(http), spent))).toBe('auth_required');
    expect(codeOf(await auth.revoke?.(authContext(http), spent))).toBe('ok');
    const elsewhere = { ...spent, attributes: { accountsServer: 'https://evil.test' } };
    expect(codeOf(await auth.revoke?.(authContext(http), elsewhere))).toBe('response_invalid');
    expect(sent).toEqual([]);
  });
});

describe('searches', () => {
  it('finds a company by domain, and drops the domains that only contain it', async () => {
    const rows = ['https://www.example.test/a', 'https://example.test.evil'].map((Website, at) => ({
      id: `365239700000064901${at}`,
      Account_Name: 'Example Co',
      Website,
    }));
    const { http, sent } = fakeHttp([{ data: rows }]);
    const got = await companies.search?.(callContext(http), { field: 'domain', value: 'Example.test' });
    expect(JSON.stringify(sent[0]?.body)).toContain("Website like '%example.test%'");
    expect(got?.ok === true && got.value.items.map(({ domain }) => domain)).toEqual(['example.test']);
  });

  it('finds nothing when no part of the text is safe to send, and refuses other fields', async () => {
    const { http, sent } = fakeHttp([]);
    const ctx = callContext(http);
    const empty = { ok: true, value: { items: [] } };
    expect(await companies.search?.(ctx, { field: 'name', value: "'%'" })).toEqual(empty);
    expect(codeOf(await companies.search?.(ctx, { field: 'email', value: 'x' }))).toBe('unsupported');
    expect(codeOf(await contacts.search?.(ctx, { field: 'name', value: 'x' }))).toBe('unsupported');
    expect(sent).toEqual([]);
  });
});

describe('the place of a new deal', () => {
  const won = { actual_value: 'Won', display_value: 'Won', forecast_type: 'Closed Won', probability: 100 };
  const stages = { fields: [{ api_name: 'Stage', pick_list_values: [won] }] };
  const layouts = { layouts: [{ id: '11', name: 'Standard', status: 'active' }] };

  it('must be named when the pipeline has no open stage or does not exist', async () => {
    for (const deal of [{}, { pipelineId: 'Gone' }]) {
      const { http, sent } = fakeHttp([stages, layouts, null]);
      const got = await convertLead(callContext(http), id, convertInput(deal));
      expect(codeOf(got)).toBe('validation_failed');
      expect(sent.some(({ method }) => method === 'POST')).toBe(false);
    }
  });

  it('is not guessed when the pipelines cannot be read', async () => {
    const { http } = fakeHttp([stages, layouts, {}]);
    expect(codeOf(await convertLead(callContext(http), id, convertInput({})))).toBe('response_invalid');
  });
});
