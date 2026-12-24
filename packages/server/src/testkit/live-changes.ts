import {
  type Capabilities,
  type ChangeKind,
  type Crm,
  ObjectType,
  receiveChanges,
  type RecordChange,
  type RecordRef,
  type Watch,
} from '../index.js';
import { type Clock, type Connector, type JsonObject, systemClock } from '../connector.js';
import type { LiveProblem } from './live-run.js';
import type { WebhookReceiver } from './webhook-receiver.js';

// The part of the live suite on changes, in section 10 of the connector contract: a watch that runs while the suite
// makes, changes and deletes its records, and must report each of them.

export interface WatchLiveInput {
  readonly crm: Crm;
  readonly connector: Connector;
  readonly options: JsonObject;
  readonly receiver: Pick<WebhookReceiver, 'address' | 'listen' | 'done'>;
  /** Absent means the system clock. */
  readonly clock?: Clock;
}

const deadlineMs = 5 * 60_000;
const pauseMs = 5_000;

const problem = (message: string, objectType?: ObjectType): LiveProblem => ({
  step: 'changes',
  message,
  ...(objectType === undefined ? {} : { objectType }),
});

/** Reads each request when it arrives, because the proof of some CRMs is good for minutes only. */
function inbox({ connector, options, receiver, clock = systemClock }: WatchLiveInput) {
  const { promise: watch, resolve: started } = Promise.withResolvers<Watch>();
  const findWatch = async (id: string) => {
    const { watchId, watch: saved } = await watch;
    return id === watchId ? saved : undefined;
  };
  const changes: RecordChange[] = [];
  const problems: LiveProblem[] = [];
  const reads: Promise<void>[] = [];
  receiver.listen((request) => {
    const read = async () => {
      const got = await receiveChanges({ connector, options, request, findWatch, clock });
      if (got.ok) changes.push(...got.value);
      else problems.push(problem(`A request could not be read: ${got.error.code}: ${got.error.message}`));
    };
    reads.push(read());
  });
  return { changes, problems, reads, started };
}

interface Expected extends RecordRef {
  readonly change: ChangeKind;
}

const operations = { created: 'create', updated: 'update', deleted: 'delete' } as const;
const checkedKinds = ['created', 'updated', 'deleted'] as const;

/** The changes the suite made to its records, of the kinds the connection says it reports. */
const expectedOf = ({ objects, changes }: Capabilities, records: readonly RecordRef[]): readonly Expected[] =>
  records.flatMap(({ objectType, id }) => {
    const reported = changes?.[objectType] ?? [];
    const made = objects[objectType]?.operations ?? [];
    const kinds = checkedKinds.filter((kind) => reported.includes(kind) && made.includes(operations[kind]));
    return kinds.map((change) => ({ objectType, id, change }));
  });

interface Running {
  readonly capabilities: Capabilities;
  readonly watch: Watch;
  readonly inbox: ReturnType<typeof inbox>;
}

/** Waits until every change of these records has come, or for five minutes. Then it stops the watch. */
async function finish(
  { crm, clock = systemClock }: WatchLiveInput,
  { capabilities, watch, inbox: { changes, problems, reads } }: Running,
  records: readonly RecordRef[],
): Promise<readonly LiveProblem[]> {
  const came = ({ id, objectType, change }: Expected) =>
    changes.some((one) => one.id === id && one.objectType === objectType && one.change === change);
  const deadline = clock.now() + deadlineMs;
  let left = expectedOf(capabilities, records).filter((each) => !came(each));
  while (left.length > 0 && clock.now() < deadline) {
    await clock.sleep(pauseMs);
    left = left.filter((each) => !came(each));
  }
  const stopped = await crm.changes.stop({ watch: watch.watch });
  await Promise.all(reads);
  return [
    ...problems,
    ...left.map(({ id, objectType, change }) => problem(`No request said that ${id} was ${change}.`, objectType)),
    ...(stopped.ok ? [] : [problem(`stop: ${stopped.error.code}: ${stopped.error.message}`)]),
  ];
}

const nothing = (message: string) => ({ finish: async () => Promise.resolve([problem(message)]) });

/** Starts a watch on every object the connection reports changes of. `finish` checks what came, and stops it. */
export async function watchLive(input: WatchLiveInput) {
  const { crm, receiver } = input;
  const capabilities = await crm.capabilities();
  if (!capabilities.ok) return nothing(`capabilities: ${capabilities.error.message}`);
  const objectTypes = ObjectType.options.filter((objectType) => capabilities.value.changes?.[objectType] !== undefined);
  if (objectTypes.length === 0) return nothing('This connection reports no changes, so it needs no address.');
  const box = inbox(input);
  const watch = await crm.changes.watch({ address: receiver.address, objectTypes });
  if (!watch.ok) return nothing(`watch: ${watch.error.code}: ${watch.error.message}`);
  box.started(watch.value);
  if (watch.value.steps !== undefined) await receiver.done(watch.value.steps);
  const running = { capabilities: capabilities.value, watch: watch.value, inbox: box };
  return { finish: async (records: readonly RecordRef[]) => finish(input, running, records) };
}
