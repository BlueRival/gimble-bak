// Searches of people by email address and phone number, written from:
// webapi/query/filter-rows (eq on a text ignores case)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { ObjectType, Page, SearchQuery } from '@gimble/server';
import { type CallContext, fail, type Outcome } from '@gimble/server/connector';
import { emailColumns } from './map/points.js';
import { quoted } from './query.js';

const phoneColumns = ['telephone1', 'telephone2', 'mobilephone'] as const;

interface Handlers<Unified> {
  readonly search: (
    ctx: CallContext,
    query: { readonly condition: string; readonly cursor?: string },
  ) => Promise<Outcome<Page<Unified>>>;
}

/** Finds the people with exactly this email address or phone number, in any column for one. */
export const personSearch =
  <Unified>(objectType: ObjectType, { search }: Handlers<Unified>) =>
  (ctx: CallContext, { field, value, cursor }: SearchQuery): Promise<Outcome<Page<Unified>>> => {
    if (field !== 'email' && field !== 'phone') {
      return Promise.resolve(fail('unsupported', `This CRM searches a ${objectType} by email or phone only.`));
    }
    const columns = field === 'email' ? emailColumns : phoneColumns;
    const condition = `(${columns.map((column) => `${column} eq ${quoted(value.trim())}`).join(' or ')})`;
    return search(ctx, { condition, ...(cursor === undefined ? {} : { cursor }) });
  };
