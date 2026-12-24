import { FieldDefinition, NoteUpdate } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { noteCreated, noteOf, noteProperties } from '../../src/map/note.js';

const definitions = [
  FieldDefinition.parse({
    objectType: 'note',
    key: 'topic',
    label: 'Topic',
    type: 'text',
    custom: true,
    required: false,
    readOnly: false,
  }),
];
const view = { definitions, settings: TenantSettings.parse({}) };
const write = (changes: object) => NoteUpdate.parse(changes);
const record = (properties: Record<string, string | null>) => ({
  id: '41',
  properties,
  createdAt: '2026-01-02T03:04:05.000Z',
  updatedAt: '2026-01-03T03:04:05.000Z',
});

describe('noteOf', () => {
  it('maps the text, the owner, the custom fields and the links to the unified note', () => {
    const links = [
      { objectType: 'contact', id: '31' },
      { objectType: 'deal', id: '9' },
    ] as const;
    const note = noteOf(
      record({ hs_note_body: 'Called back.', hubspot_owner_id: '77', topic: 'Renewal' }),
      view,
      links,
    );
    expect(note).toEqual({
      id: '41',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-03T03:04:05.000Z',
      body: 'Called back.',
      ownerId: '77',
      customFields: { topic: { type: 'text', value: 'Renewal' } },
      links,
    });
  });

  it('leaves out an empty text and an empty owner, and has no links when it links to nothing', () => {
    const note = noteOf(record({ hs_note_body: '', hubspot_owner_id: null }), view);
    expect([note.body, note.ownerId, note.links]).toEqual([undefined, undefined, []]);
  });
});

describe('noteProperties', () => {
  it('sends the text, the owner and the custom fields, and no links', () => {
    const changes = write({
      body: 'Sent the quote.',
      ownerId: '77',
      customFields: { topic: { type: 'text', value: 'Quote' } },
      links: [{ objectType: 'contact', id: '31' }],
    });
    expect(noteProperties(changes, view, [])).toEqual({
      ok: true,
      value: { hs_note_body: 'Sent the quote.', hubspot_owner_id: '77', topic: 'Quote' },
    });
  });

  it('empties the properties behind the fields named in clear', () => {
    expect(noteProperties(write({}), view, ['ownerId'])).toEqual({ ok: true, value: { hubspot_owner_id: '' } });
  });
});

describe('noteCreated', () => {
  const now = Date.parse('2026-01-05T06:07:08.000Z');

  it('places the note on the timeline now and links it with the default type of each object', () => {
    const links = [
      { objectType: 'contact', id: '31' },
      { objectType: 'company', id: '6' },
      { objectType: 'deal', id: '9' },
      { objectType: 'lead', id: '12' },
    ];
    expect(noteCreated(write({ links }), now)).toEqual({
      ok: true,
      value: {
        properties: { hs_timestamp: '2026-01-05T06:07:08.000Z' },
        associations: [
          { id: '31', typeId: 202 },
          { id: '6', typeId: 190 },
          { id: '9', typeId: 214 },
          { id: '12', typeId: 855 },
        ],
        linked: links,
      },
    });
  });

  it('refuses a link to a record a HubSpot note cannot link to', () => {
    const got = noteCreated(
      write({
        links: [
          { objectType: 'contact', id: '31' },
          { objectType: 'user', id: '5' },
        ],
      }),
      now,
    );
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'links.1' }] } });
  });
});
