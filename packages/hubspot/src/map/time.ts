// Days and moments. HubSpot keeps the close date of a deal as a moment, and shows it "based on the time zone of the
// user viewing the record". The day is taken in the time zone of the account. Written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/properties/guide (datetime properties)
import { LocalDate } from '@gimble/server';

function zoneFormat(timeZone: string) {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' });
  } catch {
    // A name that is no time zone.
    return undefined;
  }
}

/** How far the clocks of a time zone are ahead of UTC at a moment, in milliseconds. None for no known zone. */
function aheadOf(moment: number, timeZone: string | undefined): number {
  const parts = timeZone === undefined ? [] : (zoneFormat(timeZone)?.formatToParts(moment) ?? []);
  // `GMT-05:00`, or `GMT` alone for no difference.
  const name = parts.find(({ type }) => type === 'timeZoneName')?.value ?? '';
  const offset = /[+-].+/.exec(name)?.[0] ?? '+00:00';
  // Noon in UTC against noon on a clock with the offset.
  return Date.parse('2000-01-01T12:00:00Z') - Date.parse(`2000-01-01T12:00:00${offset}`);
}

/** The day a clock in the time zone shows at a moment, absent for a text that is no moment. */
export function dayIn(value: string | undefined, timeZone: string | undefined): LocalDate | undefined {
  const moment = Date.parse(value ?? '');
  if (Number.isNaN(moment)) return undefined;
  return LocalDate.parse(new Date(moment + aheadOf(moment, timeZone)).toISOString().slice(0, 10));
}

/** Noon of a day in the time zone: the moment that is that day in most other time zones too. */
export function noonOf(day: string, timeZone: string | undefined): string {
  const noon = Date.parse(`${day}T12:00:00Z`);
  return new Date(noon - aheadOf(noon, timeZone)).toISOString();
}
