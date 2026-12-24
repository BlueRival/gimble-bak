import { describe, expect, it } from 'vitest';
import { dayIn, noonOf } from '../../src/map/time.js';

describe('dayIn', () => {
  it('gives the day a clock in the time zone shows', () => {
    const late = '2026-03-02T03:30:00.000Z';
    expect([dayIn(late, 'US/Eastern'), dayIn(late, 'Pacific/Auckland'), dayIn(late, undefined)]).toEqual([
      '2026-03-01',
      '2026-03-02',
      '2026-03-02',
    ]);
  });

  it('gives nothing for a text that is no moment, and uses UTC for a time zone it does not know', () => {
    expect([dayIn('soon', 'US/Eastern'), dayIn(undefined, 'US/Eastern')]).toEqual([undefined, undefined]);
    expect(dayIn('2026-03-02T03:30:00Z', 'Nowhere/Here')).toBe('2026-03-02');
  });
});

describe('noonOf', () => {
  it.each(['US/Eastern', 'Pacific/Auckland', 'Pacific/Kiritimati', 'Asia/Kolkata', 'Etc/GMT+12', undefined])(
    'gives a moment that reads back as the same day in %s, clock changes included',
    (zone) => {
      const days = ['2026-01-01', '2026-03-08', '2026-04-05', '2026-09-27', '2026-11-01', '2026-12-31'];
      expect(days.map((day) => dayIn(noonOf(day, zone), zone))).toEqual(days);
    },
  );

  it('is noon in the time zone', () => {
    expect(noonOf('2026-01-15', 'US/Eastern')).toBe('2026-01-15T17:00:00.000Z');
  });
});
