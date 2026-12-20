import { type Crm, change, connect, continueSetup, type SetupStep, startSetup } from 'gimble';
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

interface Failed { readonly ok: false; readonly message: string }
export type Opened = { readonly ok: true; readonly crm: Crm } | Failed;

const returnUrl = 'https://app.example.com/setup/done';
const maxSteps = 5;

type Waiting = Exclude<SetupStep, { kind: 'ready' }>;

function firstChoice(fields: Extract<Waiting, { kind: 'form' }>['fields']): string {
  return fields.find(({ key }) => key === 'account')?.options?.[0]?.value ?? '';
}

/** The answers to a form, or the parameters the browser brings back from a sign-in page. */
function answersOf(step: Waiting, setup: Partial<SetupFixture> = {}): Readonly<Record<string, string>> {
  if (step.kind === 'redirect') return { ...setup.callbackParams, state: step.setupId };
  if (!step.fields.some(({ key }) => key === 'account')) return setup.inputs ?? {};
  return { account: setup.account ?? firstChoice(step.fields) };
}

async function signIn(input: OpenInput): Promise<{ readonly ok: true; readonly connection: string } | Failed> {
  const { connector, options, fetch, clock, setup } = input;
  const target = { connector, options, fetch, clock };
  let step = await startSetup({ ...target, returnUrl });
  for (let turn = 0; turn < maxSteps; turn += 1) {
    if (!step.ok) return { ok: false, message: `The setup failed: ${step.error.message}` };
    if (step.value.kind === 'ready') return { ok: true, connection: step.value.connection };
    step = await continueSetup({ ...target, setup: step.value.setup, input: answersOf(step.value, setup) });
  }
  return { ok: false, message: `The setup did not finish in ${String(maxSteps)} steps.` };
}

/** Opens a connection the way an application does: the setup loop, the version, then `connect`. */
export async function openCrm(input: OpenInput): Promise<Opened> {
  const { connector, options, version, fetch, clock } = input;
  const signed = await signIn(input);
  if (!signed.ok) return signed;
  const moved = change({ connector, options, connection: signed.connection, version });
  if (!moved.ok) return { ok: false, message: `The connection could not move to version "${version}".` };
  let saved: string = moved.value;
  const update = async (work: (current: string) => Promise<string>): Promise<string> => {
    saved = await work(saved);
    return saved;
  };
  const opened = await connect({ connector, options, connection: saved, update, fetch, clock });
  if (!opened.ok) return { ok: false, message: `connect failed: ${opened.error.message}` };
  return { ok: true, crm: opened.value };
}
