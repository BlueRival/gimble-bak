// The capabilities the objects of this connector declare. Written from:
// https://www.zoho.com/crm/developer/docs/api/v8/get-deleted-records.html (deleted records are listed for 60 days, and
// for 120 days once they are deleted for good)

/** How many days back every deleted record is listed. */
export const deletedWindowDays = 60;

/** The most links of each kind an activity has. One of a company, a deal and a lead can be given at a time. */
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

export const readWrite = { readable: true, writable: 'always', requiredOnCreate: false, clearable: true } as const;
export const readOnly = { readable: true, writable: 'never', requiredOnCreate: false, clearable: false } as const;
export const unreadable = { ...readOnly, readable: false } as const;
