// Times in Zoho CRM answers and queries, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (ISO 8601 with an offset, no fractions)
// https://www.zoho.com/crm/developer/docs/api/v8/Get-Records-through-COQL-Query.html ("you can filter records based on
// any timezones")
import { Instant, LocalDate } from '@gimble/server';

const dateTime = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

/** The instant of a Zoho date and time, absent when it is empty or not one. */
export function instantOf(value: string | null | undefined): Instant | undefined {
  const day = dateTime.exec(value ?? '')?.[1];
  if (!LocalDate.safeParse(day).success) return undefined;
  const time = new Date(value ?? '');
  return Number.isNaN(time.getTime()) ? undefined : Instant.parse(time.toISOString());
}

function zoneFormat(timeZone: string) {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' });
  } catch {
    // A name that is no time zone.
    return undefined;
  }
}

/** The offset of a time zone from UTC at a moment, such as `+05:30`, or that of UTC for no known zone. */
function offsetOf(moment: number, timeZone: string | undefined): string {
  const parts = timeZone === undefined ? undefined : zoneFormat(timeZone)?.formatToParts(moment);
  const name = parts?.find(({ type }) => type === 'timeZoneName')?.value.slice('GMT'.length) ?? '';
  return name === '' ? '+00:00' : name;
}

/** The time a clock in the zone shows, given as if it were UTC, the way Zoho writes it. */
export function wallTime(wall: number, timeZone: string | undefined): string {
  const shown = new Date(wall).toISOString().slice(0, 19);
  // The offset is that of the moment itself, which differs from the one at the same time in UTC around a clock change.
  const moment = Date.parse(`${shown}${offsetOf(wall, timeZone)}`);
  return `${shown}${offsetOf(moment, timeZone)}`;
}

/** An instant the way Zoho writes one, in UTC, cut to whole seconds. */
export const zohoTime = (instant: string) => `${new Date(instant).toISOString().slice(0, 19)}+00:00`;
