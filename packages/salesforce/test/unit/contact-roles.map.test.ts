import { describe, expect, it } from 'vitest';
import { createdId } from '../../src/composite.js';
import { roleWrites } from '../../src/map/contact-roles.js';

const deal = '006000000000001AAA';
const role = (Id: string, ContactId: string, IsPrimary = false) => ({ Id, ContactId, IsPrimary });
const type = { type: 'OpportunityContactRole' };
const added = (OpportunityId: string, ContactId: string, IsPrimary: boolean) => ({
  attributes: type,
  OpportunityId,
  ContactId,
  IsPrimary,
});
const flagged = (id: string, IsPrimary: boolean) => ({ attributes: type, id, IsPrimary });
const collection = '/services/data/v67.0/composite/sobjects';
const adding = (...records: object[]) => ({
  method: 'POST',
  url: collection,
  referenceId: 'addedRoles',
  body: { allOrNone: true, records },
});
const flagging = (...records: object[]) => ({
  method: 'PATCH',
  url: collection,
  referenceId: 'flaggedRoles',
  body: { allOrNone: true, records },
});
const removing = (...ids: string[]) => ({
  method: 'DELETE',
  url: `${collection}?ids=${ids.join(',')}&allOrNone=true`,
  referenceId: 'removedRoles',
});
const a = role('00K000000000001AAA', '003000000000001AAA', true);
const b = role('00K000000000002AAA', '003000000000002AAA');
const c = '003000000000003AAA';

describe('roleWrites', () => {
  it('adds the roles of a new deal by its reference, the first contact primary', () => {
    expect(roleWrites(createdId, [], [a.ContactId, c])).toEqual({
      ok: true,
      value: [adding(added(createdId, a.ContactId, true), added(createdId, c, false))],
    });
  });

  it('writes nothing when the contacts are the same', () => {
    expect(roleWrites(deal, [b, a], [a.ContactId, b.ContactId])).toEqual({ ok: true, value: [] });
    expect(roleWrites(createdId, [], [])).toEqual({ ok: true, value: [] });
  });

  it('adds a contact after the primary one', () => {
    expect(roleWrites(deal, [a], [a.ContactId, c])).toEqual({ ok: true, value: [adding(added(deal, c, false))] });
  });

  it('removes the roles of the contacts left out, and every role when none is left', () => {
    expect(roleWrites(deal, [a, b], [a.ContactId])).toEqual({ ok: true, value: [removing(b.Id)] });
    expect(roleWrites(deal, [a, b], [])).toEqual({ ok: true, value: [removing(a.Id, b.Id)] });
  });

  it('moves the primary flag to the new first contact, taking it off the old one first', () => {
    expect(roleWrites(deal, [a, b], [b.ContactId, a.ContactId])).toEqual({
      ok: true,
      value: [flagging(flagged(a.Id, false), flagged(b.Id, true))],
    });
  });

  it('takes the flag off before adding a new primary contact, after removing', () => {
    expect(roleWrites(deal, [a, b], [c, a.ContactId])).toEqual({
      ok: true,
      value: [removing(b.Id), flagging(flagged(a.Id, false)), adding(added(deal, c, true))],
    });
  });

  it('keeps every role of a kept contact, with only its first one primary', () => {
    const again = role('00K000000000003AAA', a.ContactId, true);
    expect(roleWrites(deal, [b, again, a], [a.ContactId, b.ContactId])).toEqual({
      ok: true,
      value: [flagging(flagged(a.Id, false))],
    });
  });

  it('adds a contact named twice once', () => {
    expect(roleWrites(createdId, [], [c, c])).toEqual({ ok: true, value: [adding(added(createdId, c, true))] });
  });

  it('refuses more than 200 roles to add or remove in one write', () => {
    const many = Array.from({ length: 201 }, (_, index) => `003${String(index).padStart(12, '0')}AAA`);
    const existing = many.map((contact, index) => role(`00K${String(index).padStart(12, '0')}AAA`, contact));
    for (const got of [roleWrites(createdId, [], many), roleWrites(deal, existing, [])])
      expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'contactIds' }] } });
    expect(roleWrites(createdId, [], many.slice(1))).toMatchObject({ ok: true });
  });
});
