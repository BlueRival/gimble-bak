import { TenantSettings } from '@gimble/server/connector';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { environmentOf, lookupTableAt } from '../../src/api.js';
import { appointmentUnified, phonecallUnified, taskUnified } from '../../src/map/activity.js';
import { callOf } from '../../src/map/call.js';
import { accountUnified, companyOf } from '../../src/map/company.js';
import { contactOf, contactUnified } from '../../src/map/contact.js';
import { dealOf, opportunityUnified } from '../../src/map/deal.js';
import { emailOf } from '../../src/map/email.js';
import { leadOf, leadUnified } from '../../src/map/lead.js';
import { meetingOf } from '../../src/map/meeting.js';
import { noteOf } from '../../src/map/note.js';
import type { View } from '../../src/map/record.js';
import { taskOf } from '../../src/map/task.js';
import { quoted } from '../../src/query.js';
import { userOf } from '../../src/user.js';
import { Row } from '../../src/vendor/record.js';

const id = '00000000-0000-4000-8000-000000000001';
// The seed is fixed, so a run is the same every time.
const runs = { seed: 20261223, numRuns: 200 };
const view: View = { definitions: [], settings: TenantSettings.parse({}) };
// A record with neither of these has no time to give an activity, so the CRM always sends them.
const times = { createdon: '2026-01-05T10:00:00Z', modifiedon: '2026-01-05T10:00:00Z' };
const value = fc.oneof(
  fc.jsonValue(),
  fc.constantFrom('', ' ', id, 'account', 'contact', '2026-02-30', '2026-02-01T00:00:00Z', '1,2', 'https://', 'a@b'),
  fc.integer(),
  fc.double(),
);
const ofColumns = (columns: readonly string[]) =>
  fc.dictionary(
    fc.constantFrom(...columns.flatMap((key) => [key, `_${key}_value`, lookupTableAt(`_${key}_value`)])),
    value.map((each) => (typeof each === 'number' && !Number.isFinite(each) ? null : each)),
    { maxKeys: 12 },
  );
const readers = [
  ['company', companyOf, Object.keys(accountUnified)],
  ['contact', contactOf, Object.keys(contactUnified)],
  ['lead', leadOf, Object.keys(leadUnified)],
  ['deal', dealOf, [...Object.keys(opportunityUnified), 'actualclosedate', 'gimble.place']],
  ['task', taskOf, Object.keys(taskUnified)],
  ['call', callOf, [...Object.keys(phonecallUnified), 'actualstart', 'phonecall_activity_parties']],
  ['meeting', meetingOf, [...Object.keys(appointmentUnified), 'appointment_activity_parties']],
  ['note', noteOf, ['subject', 'notetext', 'objectid', 'ownerid']],
  ['email', emailOf, ['subject', 'description', 'senton', 'sender', 'directioncode', 'email_activity_parties']],
  ['user', userOf, ['fullname', 'firstname', 'lastname', 'internalemailaddress', 'isdisabled']],
] as const;

describe('whatever the CRM sends in its columns', () => {
  it.each(readers)('a %s can be read', async (_name, read, columns) => {
    await fc.assert(
      fc.property(ofColumns(columns), (held) => {
        const row = Row.parse({ ...held, ...times, id });
        expect(read(row, view).id).toBe(id);
      }),
      runs,
    );
  });
});

describe('text from outside', () => {
  it('stays one quoted value in a condition', async () => {
    await fc.assert(
      fc.property(fc.string(), (text) => {
        const inside = quoted(text).slice(1, -1);
        expect(inside.replaceAll("''", '')).not.toContain("'");
        expect(inside.replaceAll("''", "'")).toBe(text);
      }),
      runs,
    );
  });

  it('gives an address of the vendor or none', async () => {
    await fc.assert(
      fc.property(fc.oneof(fc.string(), fc.webUrl(), fc.domain()), (address) => {
        const found = environmentOf(address);
        expect(found === undefined || /^https:\/\/[a-z0-9-]+\.crm\d*\.dynamics\.com$/.test(found)).toBe(true);
      }),
      runs,
    );
  });
});
