// Times in version 1 answers, written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /recents: "in UTC. Format: YYYY-MM-DD HH:MM:SS")
import { Instant, LocalDate } from '@gimble/server';

const v1Time = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/;

/** The instant of a version 1 time, absent when it is empty or not in that format. */
export function v1Instant(value: string | null | undefined): Instant | undefined {
  const parts = v1Time.exec(value ?? '');
  if (parts === null) return undefined;
  const time = new Date(`${parts[1] ?? ''}T${parts[2] ?? ''}Z`);
  return Number.isNaN(time.getTime()) ? undefined : Instant.parse(time.toISOString());
}

const rfc3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * The instant of a version 2 time, absent when it is empty or not a time. Version 2 answers in RFC 3339, written from:
 * https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /organizations/{id}: add_time "2021-01-01T00:00:00Z")
 */
export function v2Instant(value: string | null | undefined): Instant | undefined {
  const exact = Instant.safeParse(value);
  if (exact.success) return exact.data;
  const given = value ?? '';
  const exists = rfc3339.exec(given) !== null && LocalDate.safeParse(given.slice(0, 10)).success;
  return exists ? Instant.parse(new Date(given).toISOString()) : undefined;
}
