import { TenantSettings } from '@gimble/server/connector';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bundleAliasOf } from '../../src/api.js';
import { companyOf, companyUnified } from '../../src/map/company.js';
import { contactOf, contactUnified } from '../../src/map/contact.js';
import { dealOf, dealJoined, dealUnified } from '../../src/map/deal.js';
import { meetingJoined, meetingOf } from '../../src/map/meeting.js';
import type { View } from '../../src/map/record.js';
import { outcomeOf } from '../../src/map/stage.js';
import { taskOf } from '../../src/map/task.js';
import { noteOf } from '../../src/note.js';
import { z } from 'zod';
import { Row } from '../../src/vendor/record.js';

const view: View = { definitions: [], settings: TenantSettings.parse({}) };
const id = '7';
// The seed is fixed, so a run is the same every time.
const runs = { seed: 20261223, numRuns: 100 };
const Fields = z.record(z.string(), z.json());
const value = fc.oneof(
  fc.jsonValue(),
  fc.constantFrom(
    '',
    ' ',
    '7',
    '2026-02-30',
    '2026-02-01T00:00:00Z',
    '2026-02-01T00:00:00+05:30',
    'a@b',
    '1e400',
    '-1',
  ),
  fc.constantFrom([{ id: 1 }], [{ id: 1, value: 'a', is_primary: true }], { type: 'contact', id: 1 }, [1, 'x']),
  fc.integer(),
);
const ofFields = (names: readonly string[]) => fc.dictionary(fc.constantFrom(...names), value, { maxKeys: 12 });
const activity = ['title', 'description', 'owner_id', 'targetable', 'due_date', 'status', 'created_at', 'location'];
const appointment = [...activity, 'from_date', 'end_date', 'is_allday', 'creater_id', 'appointment_attendee_ids'];
const besides = ['contacts', 'users', 'sales_accounts', 'appointment_attendees'];
const readers = [
  ['company', companyOf, Object.keys(companyUnified)],
  ['contact', contactOf, Object.keys(contactUnified)],
  ['deal', dealOf, [...Object.keys(dealUnified), 'closed_date', 'contact_ids', 'contacts', 'sales_account']],
  ['task', taskOf, activity],
  ['meeting', meetingOf, appointment],
  ['note', noteOf, activity],
] as const;

describe('whatever the CRM sends in its fields', () => {
  it.each(readers)('a %s is read, or refused without a throw', async (_name, read, names) => {
    await fc.assert(
      fc.property(ofFields(names), ofFields(besides), (held, given) => {
        const row = Row.parse({ ...held, id });
        const body = Fields.parse(given);
        const joined = meetingJoined(dealJoined(row, body), body);
        expect([id, undefined]).toContain(read(joined, view)?.id);
      }),
      runs,
    );
  });

  it('a closed stage is never open, and is won or lost only by its name', async () => {
    await fc.assert(
      fc.property(fc.string(), (name) => {
        expect(outcomeOf(name, true)).not.toBe('open');
        expect(outcomeOf(name, false)).toBe('open');
      }),
      runs,
    );
  });
});

describe('the bundle alias', () => {
  it('is a host of the vendor or none', async () => {
    await fc.assert(
      fc.property(fc.oneof(fc.string(), fc.webUrl(), fc.domain()), (typed) => {
        const found = bundleAliasOf(typed);
        expect(found === undefined || /^[a-z0-9-]+\.(my)?freshworks\.com$/.test(found)).toBe(true);
      }),
      runs,
    );
  });
});
