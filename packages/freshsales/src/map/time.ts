// Times in answers and requests, written from these sections of https://developers.freshworks.com/crm/api/:
// #schema (2016-02-13T23:27:49Z; input as YYYY-MM-DD or YYYY-MM-DDTHH:MM:SSZ)
import { Instant, LocalDate } from '@gimble/server';

const format = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** The date in a value, which may carry a time. */
export const dateOf = (value: string | undefined) => LocalDate.safeParse(value?.slice(0, 10)).data;

/** The instant of a date and time with its offset, absent when it is empty or not one. */
export function instantOf(value: string | undefined): Instant | undefined {
  if (value === undefined || !format.test(value) || dateOf(value) === undefined) return undefined;
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? undefined : Instant.safeParse(time.toISOString()).data;
}

/** A moment as the CRM takes it: whole seconds. */
export const timeSent = (at: string) => `${new Date(at).toISOString().slice(0, 19)}Z`;
