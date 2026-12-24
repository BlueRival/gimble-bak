// The capabilities the objects of this connector declare. Written from:
// webapi/perform-conditional-operations-using-web-api (If-Match, on every table used here)
// Deleted records are reported only to a client that keeps a token (change tracking), so they are not listed.
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/

/** The most links of each kind an activity has: one, of one kind. */
export const maxLinks = {
  contact: 1,
  company: 1,
  deal: 1,
  lead: 1,
  user: 0,
  pipeline: 0,
  task: 0,
  call: 0,
  meeting: 0,
  note: 0,
  email: 0,
} as const;

/** What every table has in common. */
export const common = {
  modifiedSince: 'reliable',
  optimisticConcurrency: true,
  deletion: 'permanent',
} as const;

export const readWrite = { readable: true, writable: 'always', requiredOnCreate: false, clearable: true } as const;
export const kept = { ...readWrite, clearable: false } as const;
export const required = { ...kept, requiredOnCreate: true } as const;
export const createOnly = { ...kept, writable: 'create_only' } as const;
export const readOnly = { ...kept, writable: 'never' } as const;
export const unreadable = { ...readOnly, readable: false } as const;
