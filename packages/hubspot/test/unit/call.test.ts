import { CallUpdate, FieldDefinition } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { callCreated, callOf, callProperties } from '../../src/map/call.js';

const definitions = [
  FieldDefinition.parse({
    objectType: 'call',
    key: 'region',
    label: 'Region',
    type: 'text',
    custom: true,
    required: false,
    readOnly: false,
  }),
];
const view = { definitions, settings: TenantSettings.parse({}) };
const write = (changes: object) => CallUpdate.parse(changes);
const record = (properties: Record<string, string | null>) => ({
  id: '52',
  properties,
  createdAt: '2026-01-02T03:04:05.000Z',
  updatedAt: '2026-01-03T03:04:05.000Z',
});

describe('callOf', () => {
  it('maps every field, the custom fields and the links', () => {
    const links = [{ objectType: 'contact', id: '31' }] as const;
    const call = callOf(
      record({
        hs_call_title: 'Discovery call',
        hs_call_body: 'Wants a demo.',
        hubspot_owner_id: '77',
        hs_timestamp: '2026-02-01T09:00:00.000Z',
        hs_call_direction: 'OUTBOUND',
        hs_call_duration: '125400',
        hs_call_disposition: 'f240bbac-87c9-4f6e-bf70-924b57d47db7',
        hs_call_from_number: '+1 555 0100',
        hs_call_to_number: '+1 555 0199',
        region: 'North',
      }),
      view,
      links,
    );
    expect(call).toEqual({
      id: '52',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-03T03:04:05.000Z',
      subject: 'Discovery call',
      body: 'Wants a demo.',
      ownerId: '77',
      at: '2026-02-01T09:00:00.000Z',
      direction: 'outbound',
      durationSeconds: 125,
      outcome: 'f240bbac-87c9-4f6e-bf70-924b57d47db7',
      phone: '+1 555 0199',
      customFields: { region: { type: 'text', value: 'North' } },
      links,
    });
  });

  it('reads the phone of an inbound call from the number it came from', () => {
    const call = callOf(
      record({
        hs_timestamp: '2026-02-01T09:00:00.000Z',
        hs_call_direction: 'INBOUND',
        hs_call_from_number: '+1 555 0100',
        hs_call_to_number: '+1 555 0199',
      }),
      view,
    );
    expect([call.direction, call.phone]).toEqual(['inbound', '+1 555 0100']);
  });

  it('leaves out empty values, an unknown direction with its phone, and a duration that is not a number', () => {
    const call = callOf(
      record({
        hs_timestamp: '2026-02-01T09:00:00.000Z',
        hs_call_direction: 'SIDEWAYS',
        hs_call_duration: 'long',
        hs_call_disposition: '',
        hs_call_to_number: '+1 555 0199',
      }),
      view,
    );
    expect([call.direction, call.durationSeconds, call.outcome, call.phone]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('callProperties', () => {
  it('sends every field and the custom fields, and no links', () => {
    const changes = write({
      subject: 'Discovery call',
      ownerId: '77',
      at: '2026-02-01T09:00:00Z',
      direction: 'outbound',
      durationSeconds: 125,
      outcome: 'f240bbac-87c9-4f6e-bf70-924b57d47db7',
      phone: '+1 555 0199',
      customFields: { region: { type: 'text', value: 'South' } },
      links: [{ objectType: 'contact', id: '31' }],
    });
    expect(callProperties(changes, view, [])).toEqual({
      ok: true,
      value: {
        hs_call_title: 'Discovery call',
        hubspot_owner_id: '77',
        hs_timestamp: '2026-02-01T09:00:00Z',
        hs_call_direction: 'OUTBOUND',
        hs_call_duration: '125000',
        hs_call_disposition: 'f240bbac-87c9-4f6e-bf70-924b57d47db7',
        hs_call_to_number: '+1 555 0199',
        region: 'South',
      },
    });
  });

  it('sends the phone of an inbound call as the number it came from', () => {
    expect(callProperties(write({ direction: 'inbound', phone: '+1 555 0100' }), view, [])).toEqual({
      ok: true,
      value: { hs_call_direction: 'INBOUND', hs_call_from_number: '+1 555 0100' },
    });
  });

  it('refuses a phone without a direction, because the direction says which number it is', () => {
    const got = callProperties(write({ phone: '+1 555 0100' }), view, []);
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'phone' }] } });
  });

  it('empties the properties behind the fields named in clear', () => {
    expect(callProperties(write({}), view, ['outcome', 'durationSeconds'])).toEqual({
      ok: true,
      value: { hs_call_duration: '', hs_call_disposition: '' },
    });
  });
});

describe('callCreated', () => {
  it('links the call with the default type of each object and sets nothing else', () => {
    const links = [
      { objectType: 'contact', id: '31' },
      { objectType: 'company', id: '6' },
      { objectType: 'deal', id: '9' },
    ];
    expect(callCreated(write({ links }))).toEqual({
      ok: true,
      value: {
        properties: {},
        associations: [
          { id: '31', typeId: 194 },
          { id: '6', typeId: 182 },
          { id: '9', typeId: 206 },
        ],
        linked: links,
      },
    });
  });

  it('refuses a link to a record a call cannot link to', () => {
    const got = callCreated(write({ links: [{ objectType: 'user', id: '5' }] }));
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'links.0' }] } });
  });
});
