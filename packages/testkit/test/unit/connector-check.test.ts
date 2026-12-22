import { describe, expect, it } from 'vitest';
import { checkConnector } from '../../src/connector-check.js';
import {
  apply,
  companies,
  companyFeatures,
  connector,
  failed,
  features,
  field,
  mockConnector,
  signIn,
  version,
} from '../mock-connector.js';

const checksOf = (faults: readonly { check: string }[]) => faults.map(({ check }) => check);

const inCompany = { version: 'v1', objectType: 'company' } as const;
const prefix = 'Version "v1", company: ';

describe('checkConnector', () => {
  it('finds nothing wrong with a connector that keeps every rule', () => {
    expect(checkConnector(connector(), {})).toEqual([]);
  });

  it('reports a manifest that fails its schema, such as a host that is not a host name', () => {
    const bad = mockConnector({ manifest: { allowedHosts: ['https://api.example.com'] }, auth: { ...signIn, apply } });
    expect(checksOf(checkConnector(bad, {}))).toContain('manifest');
  });

  it('reports no versions, and a default version that is not one of them', () => {
    expect(checksOf(checkConnector(connector({ versions: {} }), {}))).toContain('versions');
    expect(checkConnector(connector({ defaultVersion: 'v9' }), {})).toEqual([
      { check: 'versions', message: 'The default version "v9" is not one of the versions.' },
    ]);
  });

  it('reports an object with handlers and no features, and one with features and no handlers', () => {
    const noFeatures = version({ features: {} });
    const noHandlers = version({ objects: {} });
    expect(checkConnector(connector({ versions: { v1: noFeatures } }), {})).toEqual([
      { ...inCompany, check: 'features', message: 'Version "v1", company: it has handlers but no features.' },
    ]);
    expect(checksOf(checkConnector(connector({ versions: { v1: noHandlers } }), {}))).toEqual(['features']);
  });

  it('reports each unified field the features leave out and each name that is not a unified field', () => {
    const { annualRevenue: _left, ...fields } = companyFeatures().fields;
    const company = features({ ...companyFeatures(), fields: { ...fields, size: field() } });
    const wrong = version({ features: { company } });
    expect(checkConnector(connector({ versions: { v1: wrong } }), {})).toEqual([
      { ...inCompany, check: 'fields', message: `${prefix}the features leave out the field "annualRevenue".` },
      { ...inCompany, check: 'fields', message: `${prefix}the features name "size", which is not a unified field.` },
    ]);
  });

  it('reports a field written through a name that is not a unified field of the object', () => {
    const company = features({
      ...companyFeatures(),
      fields: { ...companyFeatures().fields, name: field({ writtenThrough: 'size' }) },
    });
    const wrong = version({ features: { company } });
    expect(checkConnector(connector({ versions: { v1: wrong } }), {})).toEqual([
      {
        ...inCompany,
        check: 'fields',
        message: `${prefix}the field "name" is written through "size", which is not a unified field.`,
      },
    ]);
  });

  it('reports a delete handler without a deletion kind, and the reverse', () => {
    const { delete: _gone, ...noDelete } = companies();
    const { deletion: _kind, ...withoutDeletion } = companyFeatures();
    const withoutKind = version({ features: { company: withoutDeletion } });
    expect(checksOf(checkConnector(connector({ versions: { v1: withoutKind } }), {}))).toEqual(['deletion']);
    expect(
      checksOf(checkConnector(connector({ versions: { v1: version({ objects: { company: noDelete } }) } }), {})),
    ).toEqual(['deletion']);
  });

  it('reports search fields without a search handler, and the reverse', () => {
    const { search: _gone, ...noSearch } = companies();
    const noFields = version({ features: { company: { ...companyFeatures(), searchFields: [] } } });
    expect(checksOf(checkConnector(connector({ versions: { v1: noFields } }), {}))).toEqual(['search']);
    expect(
      checksOf(checkConnector(connector({ versions: { v1: version({ objects: { company: noSearch } }) } }), {})),
    ).toEqual(['search']);
  });

  it('reports a grant type without the functions it needs', () => {
    const noRefresh = mockConnector({ auth: { authorizationUrl: signIn.authorizationUrl, exchange: failed, apply } });
    const apiKey = mockConnector({ manifest: { grantTypes: ['api_key'] }, auth: { apply } });
    expect(checkConnector(noRefresh, {})).toEqual([
      { check: 'grants', message: 'The grant type authorization_code needs auth.refresh.' },
    ]);
    expect(checkConnector(apiKey, {})).toEqual([
      { check: 'grants', message: 'The grant type api_key needs auth.verifyApiKey.' },
    ]);
  });

  it('reports a limit rule for a kind of credentials that no grant type gives', () => {
    const rule = { kind: 'rate', scope: 'grant', limit: 20, windowMs: 2000, credentialKinds: ['api_key'] } as const;
    const auth = { authorizationUrl: signIn.authorizationUrl, exchange: failed, refresh: failed, apply };
    const oauthOnly = mockConnector({ manifest: { grantTypes: ['authorization_code'], limits: [rule] }, auth });
    expect(checkConnector(oauthOnly, {})).toEqual([
      {
        check: 'limits',
        message: 'A limit rule is for api_key credentials, which no grant type of the manifest gives.',
      },
    ]);
  });

  it('reports optimistic concurrency on an object that cannot be updated', () => {
    const { update: _gone, ...noUpdate } = companies();
    expect(
      checksOf(checkConnector(connector({ versions: { v1: version({ objects: { company: noUpdate } }) } }), {})),
    ).toEqual(['concurrency']);
  });

  it('checks every version, and names the version in each fault', () => {
    const broken = version({ features: {} });
    const faults = checkConnector(connector({ versions: { v1: version(), v2: broken } }), {});
    expect(faults.map(({ message }) => message)).toEqual(['Version "v2", company: it has handlers but no features.']);
  });
});
