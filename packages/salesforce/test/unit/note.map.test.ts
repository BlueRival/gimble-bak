import { FieldDefinition, NoteCreate, NoteUpdate } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { noteOf, noteSent } from '../../src/map/note.js';
import { SObject } from '../../src/vendor/sobject.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'note',
    key,
    label: key,
    type,
    custom: false,
    required: false,
    readOnly: false,
    ...rest,
  });

const definitions = [
  define('Id', 'text', { unifiedField: 'id', readOnly: true }),
  define('Title', 'text', { unifiedField: 'subject' }),
  define('Body', 'textarea', { unifiedField: 'body' }),
  define('OwnerId', 'reference', { unifiedField: 'ownerId' }),
  define('ParentId', 'reference', { unifiedField: 'links' }),
  define('IsPrivate', 'boolean'),
];
const view = { definitions, settings: TenantSettings.parse({ defaultCurrency: 'USD' }) };

const account = '001000000000001AAA';

const note = (extra: object = {}) =>
  SObject.parse({
    attributes: { type: 'Note', url: '/services/data/v67.0/sobjects/Note/002000000000001AAA' },
    Id: '002000000000001AAA',
    CreatedDate: '2026-01-02T03:04:05.000+0000',
    SystemModstamp: '2026-02-03T04:05:06.000+0000',
    Title: 'Call summary',
    Body: 'Wants a quote by Friday',
    OwnerId: '005000000000001AAA',
    ParentId: account,
    Parent: { attributes: { type: 'Name' }, Type: 'Account' },
    IsPrivate: false,
    ...extra,
  });

describe('noteOf', () => {
  it('reads the title, body, owner, parent and the other fields', () => {
    expect(noteOf(note(), view)).toEqual({
      id: '002000000000001AAA',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-02-03T04:05:06.000Z',
      subject: 'Call summary',
      body: 'Wants a quote by Friday',
      ownerId: '005000000000001AAA',
      customFields: { IsPrivate: { type: 'boolean', value: false } },
      links: [{ objectType: 'company', id: account }],
    });
  });

  it('reads a contact, lead or deal parent as itself', () => {
    const kinds = [
      ['Contact', 'contact'],
      ['Lead', 'lead'],
      ['Opportunity', 'deal'],
    ] as const;
    for (const [type, objectType] of kinds) {
      expect(noteOf(note({ Parent: { Type: type } }), view).links).toEqual([{ objectType, id: account }]);
    }
  });

  it('leaves out a parent with no unified type, and an empty body', () => {
    const read = noteOf(note({ Parent: { Type: 'Case' }, Body: null }), view);
    expect(read.links).toEqual([]);
    expect(read).not.toHaveProperty('body');
  });

  it('gives no link when the row does not say what the parent is, or names no parent', () => {
    expect(noteOf(note({ Parent: null }), view).links).toEqual([]);
    expect(noteOf(note({ Parent: { Type: 5 } }), view).links).toEqual([]);
    expect(noteOf(note({ ParentId: null }), view).links).toEqual([]);
  });
});

describe('noteSent', () => {
  const created = (links: readonly object[]) =>
    noteSent(NoteCreate.parse({ subject: 'Next steps', body: 'Send the quote', links }), view, []);

  it('sends the title, body and parent of a new note', () => {
    expect(created([{ objectType: 'deal', id: '006000000000001AAA' }])).toEqual({
      ok: true,
      value: { Title: 'Next steps', Body: 'Send the quote', ParentId: '006000000000001AAA' },
    });
  });

  it('refuses a note with more than one link', () => {
    const links = [
      { objectType: 'company', id: account },
      { objectType: 'contact', id: '003000000000001AAA' },
    ];
    expect(created(links)).toMatchObject({ ok: false, error: { issues: [{ path: 'links' }] } });
  });

  it('refuses a link to a record that cannot hold a note', () => {
    const refused = created([{ objectType: 'task', id: '00T000000000001AAA' }]);
    expect(refused).toMatchObject({ ok: false, error: { issues: [{ path: 'links' }] } });
  });

  it('sends only the fields an update changes, and empties the body', () => {
    const changes = NoteUpdate.parse({ subject: 'Renamed', ownerId: '005000000000002AAA' });
    expect(noteSent(changes, view, ['body'])).toEqual({
      ok: true,
      value: { Body: null, Title: 'Renamed', OwnerId: '005000000000002AAA' },
    });
  });

  it('sends the other fields as they are', () => {
    const changes = NoteUpdate.parse({ customFields: { IsPrivate: { type: 'boolean', value: true } } });
    expect(noteSent(changes, view, [])).toEqual({ ok: true, value: { IsPrivate: true } });
  });
});
