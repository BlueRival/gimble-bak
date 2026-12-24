/** Runs the live suite on a sandbox the way a connector's `test/live/` file does, and keeps what it recorded. */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { connect, inspect, type Result } from '../index.js';
import type { Clock, Connector, JsonObject } from '../connector.js';
import type { BrowserSignIn } from './browser-sign-in.js';
import type { Recorder } from './live-record.js';
import { watchLive } from './live-changes.js';
import { type LiveInput, type LiveReport, runLiveSuite } from './live-suite.js';
import { heldConnection, signIn } from './open-crm.js';
import { type RecordingFetch, recordingFetch } from './recording.js';
import { scrubEmails, scrubHosts, scrubOf } from './scrub.js';
import type { Profile } from './values.js';
import type { WebhookReceiver } from './webhook-receiver.js';

export interface LiveRunInput {
  readonly connector: Connector;
  readonly options: JsonObject;
  /** The answers to the connector's setup form, such as the API token of the sandbox. */
  readonly inputs: Readonly<Record<string, string>>;
  /** Has a person sign in, for a connector that signs in at the CRM's own page. */
  readonly signIn?: BrowserSignIn;
  /** Where the CRM reports changes to. Absent means that changes are not checked. `runLive` closes it. */
  readonly receiver?: WebhookReceiver;
  readonly seed: number;
  /** hard: names with quotes and accents, and every field that can be emptied is. Absent means plain. */
  readonly profile?: Profile;
  /**
   * The connector's fixture directory. When given, each call is saved in the folder of the connection's version, where
   * the connector's contract test replays it. Absent means nothing is saved.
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
  { readonly ok: true; readonly live: LiveReport } | { readonly ok: false; readonly message: string };

// Longer than any run, so no call reads the field definitions again and each call records only its own requests.
const fieldCacheTtlMs = 24 * 60 * 60 * 1000;

/** The value of a step that cannot fail on what the step before it made. */
export function must<T>(result: Result<T>, step: string): T {
  if (result.ok) return result.value;
  throw new Error(`${step} failed, which is a bug in Gimble: ${result.error.message}`);
}

/** Replaces the address of the account, email addresses, and then the secrets. */
function scrubFor({ manifest }: Connector, secrets: readonly string[]): Recorder['scrub'] {
  const hosts = scrubHosts(manifest.allowedHosts);
  const rest = scrubOf(secrets);
  return (text) => rest(scrubEmails(hosts(text)));
}

/** Saves each fixture as `<directory>/<version>/<file>`, scrubbed. */
function recorder(directory: string, { take }: RecordingFetch, scrub: Recorder['scrub']): Recorder {
  return {
    take,
    scrub,
    save: async (file, fixture) => {
      const target = path.join(directory, file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, `${JSON.stringify(fixture, null, 2)}\n`);
    },
  };
}

/** Signs in with `inputs` and opens the connection, with every request it sends recorded. */
async function open(input: LiveRunInput) {
  const { connector, options, inputs, fixtures, signIn: browser, receiver: _, ...rest } = input;
  const { fetch = globalThis.fetch, ...suite } = rest;
  const recording = recordingFetch(fetch);
  const runtime = { ...suite, fetch: recording.fetch };
  const signed = await signIn({ ...runtime, connector, options, setup: { inputs }, ...(browser && { browser }) });
  if (!signed.ok) return signed;
  const { connection } = signed;
  const summary = must(inspect({ connector, options, connection }), 'Reading the new connection');
  const update = heldConnection(connection);
  const opened = await connect({ ...runtime, connector, options, connection, update, fieldCacheTtlMs });
  const crm = must(opened, 'Opening the new connection');
  const scrub = scrubFor(connector, [...Object.values(inputs), summary.tenantId, summary.tenantName ?? '']);
  const folder = fixtures === undefined ? undefined : path.join(fixtures, summary.connectorVersion);
  const record = folder === undefined ? {} : { record: recorder(folder, recording, scrub) };
  return { ok: true as const, crm, suite: { ...suite, ...record } };
}

/** Runs the live suite, and checks that the CRM reports what it does when there is a receiver. */
async function runWatched({ connector, options, receiver }: LiveRunInput, suite: LiveInput): Promise<LiveReport> {
  if (receiver === undefined) return runLiveSuite(suite);
  const watch = await watchLive({ ...suite, connector, options, receiver });
  const live = await runLiveSuite(suite);
  const found = await watch.finish(live.records);
  const { log = console.log } = suite;
  for (const { objectType = '', message } of found) log(`Changes: ${objectType} ${message}`);
  return { ...live, passed: live.passed && found.length === 0, problems: [...live.problems, ...found] };
}

async function runOnce(input: LiveRunInput): Promise<LiveRunReport> {
  const opened = await open(input);
  if (!opened.ok) return opened;
  const { crm, suite } = opened;
  try {
    return { ok: true, live: await runWatched(input, { ...suite, crm }) };
  } finally {
    await crm.close();
  }
}

/**
 * Signs in with `inputs`, opens the connection and runs the live suite once. With `fixtures`, it saves every call the
 * suite makes as a call fixture, with the inputs, the account and email addresses replaced.
 */
export async function runLive(input: LiveRunInput): Promise<LiveRunReport> {
  try {
    return await runOnce(input);
  } finally {
    await input.receiver?.close();
  }
}
