/** Runs the live suite on a sandbox the way a connector's `test/live/` file does, and keeps what it recorded. */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { connect, inspect, type Result } from 'gimble';
import type { Clock, Connector, JsonObject } from 'gimble/connector';
import { type ContractReport, runConnectorContract } from './contract.js';
import { loadFixtures } from './fixtures.js';
import type { Recorder } from './live-record.js';
import { type LiveReport, runLiveSuite } from './live-suite.js';
import { heldConnection, signIn } from './open-crm.js';
import { type RecordingFetch, recordingFetch } from './recording.js';
import { scrubOf } from './scrub.js';

export interface LiveRunInput {
  readonly connector: Connector;
  readonly options: JsonObject;
  /** The answers to the connector's setup form, such as the API token of the sandbox. */
  readonly inputs: Readonly<Record<string, string>>;
  readonly seed: number;
  /**
   * The connector's fixture directory. When given, each call is saved in the folder of the connection's version, and
   * the contract suite runs on the directory. Absent means nothing is saved.
   */
  readonly fixtures?: string;
  /** Absent means `globalThis.fetch`. */
  readonly fetch?: typeof globalThis.fetch;
  /** Absent means the system clock. */
  readonly clock?: Clock;
  /** Absent means console.log. */
  readonly log?: (line: string) => void;
}

export type LiveRunReport =
  | { readonly ok: true; readonly live: LiveReport; readonly contract?: ContractReport }
  | { readonly ok: false; readonly message: string };

// Longer than any run, so no call reads the field definitions again and each call records only its own requests.
const fieldCacheTtlMs = 24 * 60 * 60 * 1000;

/** The value of a step that cannot fail on what the step before it made. */
export function must<T>(result: Result<T>, step: string): T {
  if (result.ok) return result.value;
  throw new Error(`${step} failed, which is a bug in Gimble: ${result.error.message}`);
}

/** Saves each fixture as `<directory>/<version>/<file>`, with the secrets replaced. */
function recorder(directory: string, { take }: RecordingFetch, secrets: readonly string[]): Recorder {
  return {
    take,
    scrub: scrubOf(secrets),
    save: async (file, fixture) => {
      const target = path.join(directory, file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, `${JSON.stringify(fixture, null, 2)}\n`);
    },
  };
}

/** Signs in with `inputs` and opens the connection, with every request it sends recorded. */
async function open(input: LiveRunInput) {
  const { connector, options, inputs, fixtures, fetch = globalThis.fetch, ...suite } = input;
  const recording = recordingFetch(fetch);
  const runtime = { ...suite, fetch: recording.fetch };
  const signed = await signIn({ ...runtime, connector, options, setup: { inputs } });
  if (!signed.ok) return signed;
  const { connection } = signed;
  const summary = must(inspect({ connector, options, connection }), 'Reading the new connection');
  const update = heldConnection(connection);
  const opened = await connect({ ...runtime, connector, options, connection, update, fieldCacheTtlMs });
  const crm = must(opened, 'Opening the new connection');
  const secrets = [...Object.values(inputs), summary.tenantId];
  const folder = fixtures === undefined ? undefined : path.join(fixtures, summary.connectorVersion);
  const record = folder === undefined ? {} : { record: recorder(folder, recording, secrets) };
  return { ok: true as const, crm, suite: { ...suite, ...record } };
}

/**
 * Signs in with `inputs`, opens the connection and runs the live suite once. With `fixtures`, it saves every call the
 * suite makes as a call fixture, with the inputs and the tenant id replaced, then runs the contract suite on the
 * directory, which names each saved fixture that does not replay.
 */
export async function runLive(input: LiveRunInput): Promise<LiveRunReport> {
  const opened = await open(input);
  if (!opened.ok) return opened;
  const { crm, suite } = opened;
  const { connector, options, fixtures } = input;
  try {
    const live = await runLiveSuite({ ...suite, crm });
    if (fixtures === undefined) return { ok: true, live };
    const contract = await runConnectorContract({ connector, options, fixtures: await loadFixtures(fixtures) });
    return { ok: true, live, contract };
  } finally {
    await crm.close();
  }
}
