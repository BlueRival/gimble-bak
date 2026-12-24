// Times in Zoho CRM answers and queries, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (ISO 8601 with an offset, no fractions)
// https://www.zoho.com/crm/developer/docs/api/v8/Get-Records-through-COQL-Query.html ("you can filter records based on
// any timezones")
import { Instant, LocalDate } from '@gimble/core';

const dateTime = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

/** The instant of a Zoho date and time, absent when it is empty or not one. */
export function instantOf(value: string | null | undefined): Instant | undefined {
  const day = dateTime.exec(value ?? '')?.[1];
  if (!LocalDate.safeParse(day).success) return undefined;
  const time = new Date(value ?? '');
  return Number.isNaN(time.getTime()) ? undefined : Instant.parse(time.toISOString());
}

/** An instant the way Zoho writes one, in UTC, cut to whole seconds. */
export const zohoTime = (instant: string) => `${new Date(instant).toISOString().slice(0, 19)}+00:00`;
