// Times in Salesforce answers and queries, written from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/intro_valid_date_formats.htm (dateTime
// with an offset or Z)
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_get_updated.htm (answers write the
// offset without a colon: "2013-05-08T21:20:00.000+0000")
// https://developer.salesforce.com/docs/atlas.en-us.soql_sosl.meta/soql_sosl/ (the SOQL and SOSL Reference), page
// sforce_api_calls_soql_select_dateformats.htm (a dateTime in a WHERE clause has whole seconds: 1999-01-01T23:01:01Z)
import { Instant, LocalDate } from '@gimble/server';

const dateTime = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

/** The instant of a Salesforce dateTime, absent when it is empty or not a dateTime. */
export function instantOf(value: string | null | undefined): Instant | undefined {
  const given = (value ?? '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const day = dateTime.exec(given)?.[1];
  if (!LocalDate.safeParse(day).success) return undefined;
  const time = new Date(given);
  return Number.isNaN(time.getTime()) ? undefined : Instant.parse(time.toISOString());
}

/** An instant as a SOQL dateTime literal, in UTC, cut to whole seconds. */
export const soqlTime = (instant: Instant) => `${new Date(instant).toISOString().slice(0, 19)}Z`;
