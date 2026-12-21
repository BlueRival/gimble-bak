// The field capabilities the objects of this connector declare.

export const readWrite = { readable: true, writable: 'always', requiredOnCreate: false, clearable: true } as const;
export const readOnly = { readable: true, writable: 'never', requiredOnCreate: false, clearable: false } as const;
export const unreadable = { ...readOnly, readable: false } as const;
