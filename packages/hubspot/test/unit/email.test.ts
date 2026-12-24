import { FieldDefinition, LoggedEmailUpdate } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { emailCreated, emailOf, emailProperties } from '../../src/map/email.js';

const definitions = [
  FieldDefinition.parse({
    objectType: 'email',
    key: 'region',
    label: 'Region',
    type: 'text',
    custom: true,
    required: false,
    readOnly: false,
  }),
];
const view = { definitions, settings: TenantSettings.parse({}) };
const write = (changes: object) => LoggedEmailUpdate.parse(changes);
const record = (properties: Record<string, string | null>) => ({
  id: '53',
  properties,
  createdAt: '2026-01-02T03:04:05.000Z',
  updatedAt: '2026-01-03T03:04:05.000Z',
});
const at = '2026-02-01T09:00:00.000Z';

describe('emailOf', () => {
  it('maps every field it reads, the custom fields and the links, with no recipients', () => {
    const links = [{ objectType: 'contact', id: '31' }] as const;
    const email = emailOf(
      record({
        hs_email_subject: 'Pricing',
        hs_email_text: 'Here is the price list.',
        hs_email_html: '<p>Here is the price list.</p>',
        hubspot_owner_id: '77',
        hs_timestamp: at,
        hs_email_direction: 'EMAIL',
        hs_email_from_email: 'rep@example.com',
        hs_email_to_email: 'buyer@example.com',
        region: 'North',
      }),
      view,
      links,
    );
    expect(email).toEqual({
      id: '53',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-03T03:04:05.000Z',
      subject: 'Pricing',
      body: 'Here is the price list.',
      bodyHtml: '<p>Here is the price list.</p>',
      ownerId: '77',
      at,
      direction: 'outbound',
      from: 'rep@example.com',
      to: [],
      cc: [],
      customFields: { region: { type: 'text', value: 'North' } },
      links,
    });
  });

  it('reads a reply as inbound, and a forwarded email with no direction', () => {
    const reply = emailOf(record({ hs_timestamp: at, hs_email_direction: 'INCOMING_EMAIL' }), view);
    const forwarded = emailOf(record({ hs_timestamp: at, hs_email_direction: 'FORWARDED_EMAIL' }), view);
    expect([reply.direction, 'direction' in forwarded]).toEqual(['inbound', false]);
  });
});

describe('emailProperties', () => {
  it('sends every field, the sender and recipients as headers, and the custom fields, and no links', () => {
    const changes = write({
      subject: 'Pricing',
      body: 'Here is the price list.',
      bodyHtml: '<p>Here is the price list.</p>',
      ownerId: '77',
      at,
      direction: 'inbound',
      from: 'buyer@example.com',
      to: ['rep@example.com', 'team@example.com'],
      cc: ['boss@example.com'],
      customFields: { region: { type: 'text', value: 'South' } },
      links: [{ objectType: 'contact', id: '31' }],
    });
    expect(emailProperties(changes, view, [])).toEqual({
      ok: true,
      value: {
        hs_email_subject: 'Pricing',
        hs_email_text: 'Here is the price list.',
        hs_email_html: '<p>Here is the price list.</p>',
        hubspot_owner_id: '77',
        hs_timestamp: at,
        hs_email_direction: 'INCOMING_EMAIL',
        hs_email_headers: JSON.stringify({
          from: { email: 'buyer@example.com' },
          to: [{ email: 'rep@example.com' }, { email: 'team@example.com' }],
          cc: [{ email: 'boss@example.com' }],
          bcc: [],
        }),
        region: 'South',
      },
    });
  });

  it('sends headers with no sender when none is given', () => {
    const got = emailProperties(write({ to: ['rep@example.com'], cc: [] }), view, []);
    const headers = JSON.stringify({ to: [{ email: 'rep@example.com' }], cc: [], bcc: [] });
    expect(got).toEqual({ ok: true, value: { hs_email_headers: headers } });
  });

  it('sends no headers when no sender or recipient is given, and empties the fields named in clear', () => {
    expect(emailProperties(write({ direction: 'outbound' }), view, ['bodyHtml'])).toEqual({
      ok: true,
      value: { hs_email_html: '', hs_email_direction: 'EMAIL' },
    });
  });
});

describe('emailCreated', () => {
  it('links the email with the default type of each object and sets nothing else', () => {
    const links = [
      { objectType: 'contact', id: '31' },
      { objectType: 'company', id: '6' },
      { objectType: 'deal', id: '9' },
    ];
    expect(emailCreated(write({ links }))).toEqual({
      ok: true,
      value: {
        properties: {},
        associations: [
          { id: '31', typeId: 198 },
          { id: '6', typeId: 186 },
          { id: '9', typeId: 210 },
        ],
        linked: links,
      },
    });
  });

  it('refuses a link to a record an email cannot link to', () => {
    const got = emailCreated(write({ links: [{ objectType: 'lead', id: '5' }] }));
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'links.0' }] } });
  });
});
