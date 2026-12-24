// Times in Dataverse answers, written from:
// webapi/query/select-columns (2023-04-07T21:59:01Z)
// behavior-format-date-time-attribute (a column with the behavior DateOnly holds a date)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { Instant, LocalDate } from '@gimble/server';

/** The instant of a date and time, absent when it is empty or not one. */
export function instantOf(value: string | null | undefined): Instant | undefined {
  const time = Date.parse(value ?? '');
  return Number.isNaN(time) || value?.includes('T') !== true ? undefined : Instant.parse(new Date(time).toISOString());
}

/** The date in a value, which may carry a time. */
export const dateOf = (value: string | undefined) => LocalDate.safeParse(value?.slice(0, 10)).data;
