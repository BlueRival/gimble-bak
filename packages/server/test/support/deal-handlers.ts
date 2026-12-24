import { vi } from 'vitest';
import type { ObjectHandlers } from '../../src/contract/connector.js';
import { RemoteId } from '../../src/model/primitives.js';
import { deal } from '../samples/deals.js';

export type Deals = Required<NonNullable<ObjectHandlers['deal']>>;

/** The handler of deals, which answers every call well. */
export function handlers() {
  return {
    list: vi.fn<Deals['list']>(async () => ({ ok: true, value: { items: [deal()] } })),
    get: vi.fn<Deals['get']>(async () => ({ ok: true, value: deal() })),
    create: vi.fn<Deals['create']>(async () => ({ ok: true, value: deal() })),
    update: vi.fn<Deals['update']>(async () => ({ ok: true, value: deal() })),
    delete: vi.fn<Deals['delete']>(async () => ({ ok: true, value: undefined })),
    search: vi.fn<Deals['search']>(async () => ({ ok: true, value: { items: [deal()] } })),
    listDeleted: vi.fn<Deals['listDeleted']>(async () => ({
      ok: true,
      value: { items: [{ id: RemoteId.parse('d-9') }], nextCursor: 'next' },
    })),
  } satisfies Deals;
}
