// Finding contacts and leads by email address or phone number, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/search-records.html (GET /{module}/search?phone=, which looks in every
// phone field; a record written a moment ago can be missing)
import type { EmailAddress, Page, PhoneNumber, SearchQuery } from '@gimble/server';
import { type CallContext, fail, normalizeEmail, phoneDigits, type Outcome } from '@gimble/server/connector';
import { textCondition } from './coql.js';
import { emailFields } from './map/contact.js';
import type { recordHandlers } from './records.js';

interface Person {
  readonly emails: readonly EmailAddress[];
  readonly phones: readonly PhoneNumber[];
}

/** The rows whose email fields hold the address, or nothing when no part of it is safe to send. */
function emailCondition(address: string, has: ReadonlySet<string>): string | undefined {
  const conditions = emailFields
    .filter((key) => key === 'Email' || has.has(key))
    .flatMap((key) => textCondition(key, address) ?? []);
  return conditions.length === 0 ? undefined : conditions.join(' or ');
}

/** The search of a module of people. Only exact matches are kept. */
export function personSearch<Unified extends Person, Changes>(
  objectType: 'contact' | 'lead',
  handlers: ReturnType<typeof recordHandlers<Unified, Changes>>,
) {
  return async (ctx: CallContext, { field, value, cursor }: SearchQuery): Promise<Outcome<Page<Unified>>> => {
    const from = cursor === undefined ? {} : { cursor };
    if (field === 'phone') {
      const phone = phoneDigits(value);
      const page = await handlers.byPhone(ctx, { phone: value, ...from });
      return keep(page, ({ phones }) => phones.some(({ number }) => phoneDigits(number) === phone));
    }
    if (field !== 'email') return fail('unsupported', 'This CRM searches people by email or phone only.');
    const definitions = await ctx.fields.definitions(objectType);
    if (!definitions.ok) return definitions;
    const email = normalizeEmail(value);
    const condition = emailCondition(email, new Set<string>(definitions.value.map(({ key }) => key)));
    if (condition === undefined) return { ok: true, value: { items: [] } };
    const page = await handlers.search(ctx, { condition, ...from });
    return keep(page, ({ emails }) => emails.some(({ address }) => normalizeEmail(address) === email));
  };
}

function keep<T>(page: Outcome<Page<T>>, same: (item: T) => boolean): Outcome<Page<T>> {
  return page.ok ? { ok: true, value: { ...page.value, items: page.value.items.filter(same) } } : page;
}
