// Times in version 1 answers, written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /recents: "in UTC. Format: YYYY-MM-DD HH:MM:SS")
import { Instant } from 'gimble';

const v1Time = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/;

/** The instant of a version 1 time, absent when it is empty or not in that format. */
export function v1Instant(value: string | null | undefined): Instant | undefined {
  const parts = v1Time.exec(value ?? '');
  if (parts === null) return undefined;
  const time = new Date(`${parts[1] ?? ''}T${parts[2] ?? ''}Z`);
  return Number.isNaN(time.getTime()) ? undefined : Instant.parse(time.toISOString());
}
