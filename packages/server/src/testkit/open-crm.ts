import {
  type Crm,
  type InputField,
  type UpdateConnection,
  change,
  connect,
  continueSetup,
  type SetupStep,
  startSetup,
} from '../index.js';
import type { Clock, Connector, JsonObject } from '../connector.js';
import type { BrowserSignIn } from './browser-sign-in.js';
import type { SetupFixture } from './fixtures.js';

/** What `openCrm` needs: the connector as `fixtureConnector` marks it, and the network and clock to use. */
export interface OpenInput {
  readonly connector: Connector;
  readonly options: JsonObject;
  readonly version: string;
  readonly setup: SetupFixture | undefined;
  readonly fetch: typeof globalThis.fetch;
  readonly clock: Clock;
}

interface Failed {
  readonly ok: false;
  readonly message: string;
}
export type Opened = { readonly ok: true; readonly crm: Crm } | Failed;

const returnUrl = 'https://app.example.com/setup/done';

type Waiting = Exclude<SetupStep, { kind: 'ready' }>;

/** The answers to a form, or the parameters the browser brings back from a sign-in page. */
export function answersOf(step: Waiting, setup: Partial<SetupFixture> = {}): Readonly<Record<string, string>> {
  if (step.kind === 'redirect') return { ...setup.callbackParams, state: step.setupId };
  const account = step.fields.find(({ key }) => key === 'account');
  if (account === undefined) return setup.inputs ?? {};
  return { account: setup.account ?? firstChoice(account) };
}

function firstChoice({ options = [] }: InputField): string {
  return options[0]?.value ?? '';
}

/** What `signIn` needs: the connector, and the answers the setup asks for. Absent fetch and clock mean the system's. */
export interface SignInInput {
  readonly connector: Connector;
  readonly options: JsonObject;
  readonly setup: Partial<SetupFixture> | undefined;
  /** A person who signs in. Absent means the setup's `callbackParams` answer the sign-in page. */
  readonly browser?: BrowserSignIn;
  readonly fetch?: typeof globalThis.fetch;
  readonly clock?: Clock;
}

/** Runs the setup the way an application does, answering each step from `setup`, and gives the saved connection. */
export async function signIn(input: SignInInput): Promise<{ readonly ok: true; readonly connection: string } | Failed> {
  const { setup, browser, ...target } = input;
  // Core's setup moves forward at each step (inputs, sign-in, account) or fails, so this loop ends.
  let step = await startSetup({ ...target, returnUrl: browser?.returnUrl ?? returnUrl });
  while (step.ok) {
    const { value } = step;
    if (value.kind === 'ready') return { ok: true, connection: value.connection };
    const byPerson = value.kind === 'redirect' ? await browser?.authorize(value.url) : undefined;
    step = await continueSetup({ ...target, setup: value.setup, input: byPerson ?? answersOf(value, setup) });
  }
  return { ok: false, message: `The setup failed: ${step.error.message}` };
}

/** The `update` of a connection that an application keeps in memory. */
export function heldConnection(first: string): UpdateConnection {
  let saved = first;
  return async (work) => {
    saved = await work(saved);
    return saved;
  };
}

/** Opens a connection the way an application does: the setup loop, the version, then `connect`. */
export async function openCrm(input: OpenInput): Promise<Opened> {
  const { connector, options, version, fetch, clock } = input;
  const signed = await signIn(input);
  if (!signed.ok) return signed;
  const moved = change({ connector, options, connection: signed.connection, version });
  const connection = moved.ok ? moved.value : signed.connection;
  const update = heldConnection(connection);
  // connect fails only for what change already checked, so one message covers both.
  const opened = moved.ok ? await connect({ connector, options, connection, update, fetch, clock }) : moved;
  if (!opened.ok) return { ok: false, message: `Version "${version}" could not be opened: ${opened.error.message}` };
  return { ok: true, crm: opened.value };
}
