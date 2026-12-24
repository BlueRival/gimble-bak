// Searches, written from these sections of https://developers.freshworks.com/crm/api/:
// #lookup_search (an exact match on one field: name, and email for contacts; no pages)
import type { Page, SearchQuery } from '@gimble/server';
import { type CallContext, fail, normalizeEmail, normalizeName, type Outcome } from '@gimble/server/connector';
import { emailsOf, nameOf } from './map/contact.js';
import { text } from './map/record.js';
import { answerOf, request } from './request.js';
import { foundIn, type Row } from './vendor/record.js';

type Field = SearchQuery['field'];

/** Whether a record holds exactly the value asked for. */
const matches: Partial<Record<Field, (row: Row, value: string) => boolean>> = {
  email: (row, value) => emailsOf(row).some(({ address }) => normalizeEmail(address) === normalizeEmail(value)),
  name: (row, value) =>
    [text(row, 'name'), nameOf(row)].some((name) => name && normalizeName(name) === normalizeName(value)),
};

interface Searched<Unified> {
  readonly objectType: 'company' | 'contact' | 'deal';
  readonly path: string;
  readonly name: string;
  readonly searchFields: readonly Field[];
  readonly found: (ctx: CallContext, rows: readonly Row[]) => Promise<Outcome<readonly Unified[]>>;
}

/** Finds the records with exactly the value asked for. */
export const searchOf =
  <Unified>({ objectType, path, name, searchFields, found }: Searched<Unified>) =>
  async (ctx: CallContext, { field, value }: SearchQuery): Promise<Outcome<Page<Unified>>> => {
    const match = searchFields.includes(field) ? matches[field] : undefined;
    if (match === undefined) {
      return fail('unsupported', `This CRM searches a ${objectType} by ${searchFields.join(' or ')} only.`);
    }
    const query = { q: value.trim(), f: field, entities: name };
    const sent = { ...request(ctx, `${objectType}.search`, 'lookup'), query };
    const got = await answerOf(ctx, sent, foundIn(path));
    if (!got.ok) return got;
    const items = await found(
      ctx,
      got.value.filter((row) => match(row, value)),
    );
    return items.ok ? { ok: true, value: { items: items.value } } : items;
  };
