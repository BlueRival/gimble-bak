import { ContactUpdate, FieldDefinition } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { contactOf, contactProperties } from '../../src/map/contact.js';

const definitions = [
  FieldDefinition.parse({
    objectType: 'contact',
    key: 'vip',
    label: 'VIP',
    type: 'boolean',
    custom: true,
    required: false,
    readOnly: false,
  }),
];
const view = { definitions, settings: TenantSettings.parse({ defaultCurrency: 'USD' }) };
const write = (changes: object) => ContactUpdate.parse(changes);

const record = (properties: Record<string, string | null>) => ({
  id: '31',
  properties,
  createdAt: '2026-01-02T03:04:05.000Z',
  updatedAt: '2026-01-03T03:04:05.000Z',
});

describe('contactOf', () => {
  it('maps the standard properties to the unified contact', () => {
    const contact = contactOf(
      record({
        firstname: 'Ada',
        lastname: 'Example',
        jobtitle: 'Engineer',
        hubspot_owner_id: '77',
        email: 'ada@example.com',
        vip: 'true',
      }),
      view,
    );
    expect(contact).toEqual({
      id: '31',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-03T03:04:05.000Z',
      name: 'Ada Example',
      firstName: 'Ada',
      lastName: 'Example',
      title: 'Engineer',
      ownerId: '77',
      emails: [{ address: 'ada@example.com', kind: 'other', primary: true }],
      phones: [],
      addresses: [],
      status: 'active',
      customFields: { vip: { type: 'boolean', value: true } },
    });
  });

  it('sets companyId to the linked primary company', () => {
    expect(contactOf(record({ firstname: 'Ada' }), view, { companyId: '6' }).companyId).toBe('6');
  });

  it('falls back to the email, then the id, when there is no name', () => {
    expect(contactOf(record({ email: 'ada@example.com' }), view).name).toBe('ada@example.com');
    expect(contactOf(record({ firstname: ' ' }), view).name).toBe('31');
  });

  it('reads the work, mobile and fax numbers, with the work number primary', () => {
    const contact = contactOf(record({ phone: '+1 555 0100', mobilephone: '+1 555 0101', fax: '+1 555 0102' }), view);
    expect(contact.phones).toEqual([
      { number: '+1 555 0100', kind: 'work', primary: true },
      { number: '+1 555 0101', kind: 'mobile', primary: false },
      { number: '+1 555 0102', kind: 'fax', primary: false },
    ]);
  });

  it('reads the address', () => {
    const contact = contactOf(record({ address: '1 Main St', city: 'Springfield', zip: '12345' }), view);
    expect(contact.addresses).toEqual([
      { kind: 'other', line1: '1 Main St', city: 'Springfield', postalCode: '12345' },
    ]);
  });

  it('leaves out an email too short to be one', () => {
    expect(contactOf(record({ email: 'a@' }), view).emails).toEqual([]);
  });
});

describe('contactProperties', () => {
  it('maps a write to HubSpot properties', () => {
    const sent = contactProperties(
      write({
        firstName: 'Ada',
        title: 'Engineer',
        emails: [{ address: 'ada@example.com', kind: 'work', primary: true }],
        customFields: { vip: { type: 'boolean', value: true } },
      }),
      view,
    );
    expect(sent).toEqual({
      ok: true,
      value: { firstname: 'Ada', jobtitle: 'Engineer', email: 'ada@example.com', vip: 'true' },
    });
  });

  it('sets each phone kind and empties the kinds not given', () => {
    const sent = contactProperties(write({ phones: [{ number: '+1 555 0101', kind: 'mobile', primary: true }] }), view);
    expect(sent).toEqual({ ok: true, value: { phone: '', mobilephone: '+1 555 0101', fax: '' } });
  });

  it('empties the email and the address when the lists are empty', () => {
    const sent = contactProperties(write({ emails: [], addresses: [] }), view);
    expect(sent).toEqual({
      ok: true,
      value: { email: '', address: '', city: '', state: '', zip: '', country: '' },
    });
  });

  it('empties the properties behind the fields an update clears', () => {
    expect(contactProperties(write({}), view, ['title', 'ownerId'])).toEqual({
      ok: true,
      value: { jobtitle: '', hubspot_owner_id: '' },
    });
  });

  it('refuses what HubSpot cannot keep on a contact', () => {
    const email = (address: string) => ({ address, kind: 'work', primary: false });
    const phone = (kind: string) => ({ number: '+1 555 0100', kind, primary: false });
    const cases = [
      { emails: [email('a@example.com'), email('b@example.com')] },
      { phones: [phone('mobile'), phone('mobile')] },
      { phones: [phone('home')] },
    ];
    for (const changes of cases) {
      expect(contactProperties(write(changes), view)).toMatchObject({
        ok: false,
        error: { code: 'validation_failed' },
      });
    }
  });
});
