// The capabilities the objects of this connector declare. Written from:
// https://www.zoho.com/crm/developer/docs/api/v8/get-deleted-records.html (deleted records are listed for 60 days, and
// for 120 days once they are deleted for good)

/** How many days back every deleted record is listed. */
export const deletedWindowDays = 60;

export const readWrite = { readable: true, writable: 'always', requiredOnCreate: false, clearable: true } as const;
export const readOnly = { readable: true, writable: 'never', requiredOnCreate: false, clearable: false } as const;
export const unreadable = { ...readOnly, readable: false } as const;
