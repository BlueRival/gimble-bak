/** One value of every type a custom field can hold. */
export const customFieldValues = [
  { type: 'text', value: 'Gold' },
  { type: 'textarea', value: 'Line one\nLine two' },
  { type: 'number', value: '12345678901234567890.123' },
  { type: 'percent', value: '12.5' },
  { type: 'money', value: { amount: '99.90', currency: 'EUR' } },
  { type: 'boolean', value: false },
  { type: 'date', value: '2026-12-13' },
  { type: 'datetime', value: '2026-12-13T07:10:00Z' },
  { type: 'enum', value: 'tier_1' },
  { type: 'multi_enum', value: ['a', 'b'] },
  { type: 'email', value: 'pat@example.com' },
  { type: 'phone', value: '+1 555 0100' },
  { type: 'url', value: 'https://example.com' },
  { type: 'reference', value: { objectType: 'company', id: 'c-1' } },
  { type: 'user', value: 'u-1' },
];
