// The capabilities the objects of this connector declare. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/resources_getdeleted.htm (the delete log
// goes back 15 days at most)

/** How many days back deleted records are listed. */
export const deletedWindowDays = 15;

export const readWrite = { readable: true, writable: 'always', requiredOnCreate: false, clearable: true } as const;
export const readOnly = { readable: true, writable: 'never', requiredOnCreate: false, clearable: false } as const;
export const unreadable = { ...readOnly, readable: false } as const;
