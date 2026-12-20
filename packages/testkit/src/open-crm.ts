import { type Crm, type InputField, change, connect, continueSetup, type SetupStep, startSetup } from 'gimble';
import type { Clock, Connector, JsonObject } from 'gimble/connector';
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

async function signIn(input: OpenInput): Promise<{ readonly ok: true; readonly connection: string } | Failed> {
  const { connector, options, fetch, clock, setup } = input;
  const target = { connector, options, fetch, clock };
  // Core's setup moves forward at each step (inputs, sign-in, account) or fails, so this loop ends.
  let step = await startSetup({ ...target, returnUrl });
  while (step.ok) {
    const { value } = step;
    if (value.kind === 'ready') return { ok: true, connection: value.connection };
    step = await continueSetup({ ...target, setup: value.setup, input: answersOf(value, setup) });
  }
  return { ok: false, message: `The setup failed: ${step.error.message}` };
}

/** Opens a connection the way an application does: the setup loop, the version, then `connect`. */
export async function openCrm(input: OpenInput): Promise<Opened> {
  const { connector, options, version, fetch, clock } = input;
  const signed = await signIn(input);
  if (!signed.ok) return signed;
  const moved = change({ connector, options, connection: signed.connection, version });
  let saved: string = moved.ok ? moved.value : signed.connection;
  const update = async (work: (current: string) => Promise<string>): Promise<string> => {
    saved = await work(saved);
    return saved;
  };
  // connect fails only for what change already checked, so one message covers both.
  const opened = moved.ok ? await connect({ connector, options, connection: saved, update, fetch, clock }) : moved;
  if (!opened.ok) return { ok: false, message: `Version "${version}" could not be opened: ${opened.error.message}` };
  return { ok: true, crm: opened.value };
}
