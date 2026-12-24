// What the objects of this connector have in common. Records have no version, and no list gives the deleted ones.

/** An activity is linked to one record. */
export const maxLinks = {
  contact: 1,
  company: 1,
  deal: 1,
  lead: 0,
  user: 0,
  pipeline: 0,
  task: 0,
  call: 0,
  meeting: 0,
  note: 0,
  email: 0,
} as const;

export const common = {
  modifiedSince: 'best_effort',
  optimisticConcurrency: false,
} as const;

export const readWrite = { readable: true, writable: 'always', requiredOnCreate: false, clearable: true } as const;
export const kept = { ...readWrite, clearable: false } as const;
export const required = { ...kept, requiredOnCreate: true } as const;
export const createOnly = { ...kept, writable: 'create_only' } as const;
export const readOnly = { ...kept, writable: 'never' } as const;
export const unreadable = { ...readOnly, readable: false } as const;
