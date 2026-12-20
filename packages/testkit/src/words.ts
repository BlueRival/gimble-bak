// Word lists for test data: common and invented words, ASCII in source. Nothing here names a real person or company.

export const firstNames = [
  'Ada',
  'Ben',
  'Cora',
  'Dev',
  'Elle',
  'Finn',
  'Gia',
  'Hugo',
  'Iris',
  'Jon',
  'Kai',
  'Lena',
  'Milo',
  'Nora',
  'Owen',
  'Pia',
  'Quinn',
  'Rosa',
  'Sam',
  'Tess',
] as const;

export const lastNames = [
  'Archer',
  'Brook',
  'Carver',
  'Dale',
  'Ellis',
  'Ford',
  'Grove',
  'Hale',
  'Irwin',
  'Jory',
  'Keel',
  'Lark',
  'Marsh',
  'Nash',
  'Oakes',
  'Penn',
  'Reed',
  'Stone',
  'Thorn',
  'Vale',
] as const;

/** Names that break careless code: apostrophes, quotes, and letters outside ASCII written as escapes. */
export const hardNames = [
  "O'Brien",
  'Ana "Jo"',
  'Jos\u00e9',
  'M\u00fcller',
  '\u00c5sa',
  'Fran\u00e7ois',
  'Zo\u00eb',
  'Bj\u00f6rk',
] as const;

export const companyWords = [
  'Amber',
  'Birch',
  'Cobalt',
  'Delta',
  'Ember',
  'Fable',
  'Granite',
  'Harbor',
  'Indigo',
  'Juniper',
  'Kestrel',
  'Lumen',
  'Meadow',
  'Nimbus',
  'Orchid',
  'Pylon',
  'Quartz',
  'Ridge',
  'Summit',
  'Tundra',
] as const;

export const companyKinds = ['Labs', 'Works', 'Supply', 'Systems', 'Partners', 'Foods', 'Studio', 'Group'] as const;

export const nouns = [
  'plan',
  'order',
  'review',
  'renewal',
  'proposal',
  'update',
  'invoice',
  'demo',
  'contract',
  'question',
  'budget',
  'launch',
  'meeting',
  'report',
  'request',
  'project',
  'quote',
  'trial',
  'visit',
  'call',
] as const;

export const verbs = [
  'send',
  'check',
  'confirm',
  'prepare',
  'discuss',
  'follow up on',
  'share',
  'sign',
  'plan',
  'book',
] as const;

export const adjectives = [
  'new',
  'annual',
  'quick',
  'final',
  'second',
  'open',
  'small',
  'large',
  'early',
  'late',
] as const;

export const streets = ['Lantern', 'Willowmere', 'Copperleaf', 'Brindle', 'Foxglove', 'Marrow', 'Quillon'] as const;

export const cities = ['Eastvale', 'Northbrook', 'Westmere', 'Southwick', 'Lowhaven', 'Highcombe'] as const;

export const domains = ['example.com', 'example.org', 'example.net'] as const;
