import { CustomFieldWrite, FieldDefinition } from '@gimble/server';
import { TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { currencySent } from '../../src/map/record.js';

const define = (key: string, type: string) =>
  FieldDefinition.parse({ objectType: 'deal', key, label: key, type, custom: false, required: false, readOnly: false });

const budget = define('Budget__c', 'money');
/** An org with one currency, whose currency is known. */
const single = { definitions: [budget], settings: TenantSettings.parse({ defaultCurrency: 'USD' }) };
/** An org with several currencies: each record has its own, in CurrencyIsoCode. */
const multi = { definitions: [budget, define('CurrencyIsoCode', 'enum')], settings: TenantSettings.parse({}) };
const custom = (fields: object) => CustomFieldWrite.parse(fields);
const money = (currency?: string) => ({ type: 'money', value: { amount: '1', ...(currency ? { currency } : {}) } });

describe('currencySent', () => {
  it('sends nothing when no amount names a currency', () => {
    expect(currencySent(multi, [['amount', undefined]], custom({ Budget__c: money() }))).toEqual({
      ok: true,
      value: {},
    });
  });

  it('sends nothing for amounts in the currency of an org with one currency, and refuses any other', () => {
    expect(currencySent(single, [['amount', 'USD']], undefined)).toEqual({ ok: true, value: {} });
    expect(currencySent(single, [['amount', 'EUR']], undefined)).toMatchObject({
      ok: false,
      error: { code: 'validation_failed', issues: [{ path: 'amount' }] },
    });
  });

  it('refuses a currency when the currency of an org with one currency is not known', () => {
    const unknown = { definitions: [budget], settings: TenantSettings.parse({}) };
    expect(currencySent(unknown, [], custom({ Budget__c: money('USD') }))).toMatchObject({
      ok: false,
      error: { issues: [{ path: 'customFields.Budget__c' }] },
    });
  });

  it('sets the currency of the record in an org with several, even to the default one', () => {
    expect(currencySent(multi, [['amount', 'EUR']], custom({ Budget__c: money('EUR') }))).toEqual({
      ok: true,
      value: { CurrencyIsoCode: 'EUR' },
    });
    const usd = { ...multi, settings: TenantSettings.parse({ defaultCurrency: 'USD' }) };
    expect(currencySent(usd, [['amount', 'USD']], undefined)).toEqual({ ok: true, value: { CurrencyIsoCode: 'USD' } });
  });

  it('refuses amounts in two currencies, since a record has one', () => {
    expect(currencySent(multi, [['amount', 'EUR']], custom({ Budget__c: money('GBP') }))).toMatchObject({
      ok: false,
      error: { code: 'validation_failed', issues: [{ path: 'customFields.Budget__c' }] },
    });
  });

  it('counts a currency written to CurrencyIsoCode itself, and refuses one that differs from the amounts', () => {
    const set = (code: string) => custom({ CurrencyIsoCode: { type: 'enum', value: code } });
    expect(currencySent(multi, [['amount', 'EUR']], set('EUR'))).toEqual({
      ok: true,
      value: { CurrencyIsoCode: 'EUR' },
    });
    expect(currencySent(multi, [['amount', 'EUR']], set('GBP'))).toMatchObject({
      ok: false,
      error: { issues: [{ path: 'customFields.CurrencyIsoCode' }] },
    });
  });
});
