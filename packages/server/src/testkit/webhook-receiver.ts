import { once } from 'node:events';
import { createServer, type IncomingMessage } from 'node:http';
import { buffer } from 'node:stream/consumers';
import { z } from 'zod';
import type { ReceivedRequest, WatchStep } from '../index.js';

/** Where the requests of a watch arrive while the live suite runs. */
export interface WebhookReceiver {
  /** The public address the CRM calls. */
  readonly address: string;
  /** Gives each request that arrives from now on to `receive`. */
  readonly listen: (receive: (request: ReceivedRequest) => void) => void;
  /** Has a person do these steps at the CRM, and waits until they say that they are done. */
  readonly done: (steps: readonly WatchStep[]) => Promise<void>;
  readonly close: () => Promise<void>;
}

export interface WebhookReceiverInput {
  /** A public https address that forwards to `port` on this machine, such as that of a tunnel. */
  readonly address: string;
  /** 0 takes a free one. */
  readonly port: number;
  /** Receives the steps to do. They hold the secret of the watch. Absent means console.log. */
  readonly log?: (line: string) => void;
}

const donePath = '/done';
const Address = z.object({ port: z.number() });

const shown = ({ text, values }: WatchStep) =>
  [text, ...values.map(({ label, value }) => `  ${label}: ${value}`)].join('\n');

/** The request as the CRM sent it: its address is the public one, whatever forwarded it here. */
async function received(request: IncomingMessage, address: string): Promise<ReceivedRequest> {
  const { method = '', url = '', headers } = request;
  return { method, url: new URL(url, address).href, headers, body: await buffer(request) };
}

const isDone = ({ method, url }: ReceivedRequest) => method === 'GET' && new URL(url).pathname === donePath;

/** A server on this machine that answers each request with 200, and then gives it to `take`. */
async function listening({ address, port }: WebhookReceiverInput, take: (request: ReceivedRequest) => void) {
  const server = createServer((request, response) => {
    const answer = async () => {
      const got = await received(request, address);
      response.writeHead(200, { connection: 'close' }).end();
      take(got);
    };
    answer().catch(() => response.destroy());
  });
  server.listen(port, 'localhost');
  await once(server, 'listening');
  return { server, local: `http://localhost:${String(Address.parse(server.address()).port)}` };
}

/**
 * Listens on this machine for the requests of a watch, and answers each one with 200 before it is read, because a CRM
 * waits only a few seconds.
 */
export async function webhookReceiver(input: WebhookReceiverInput) {
  const { address, log = console.log } = input;
  const { promise: told, resolve: tell } = Promise.withResolvers<undefined>();
  let receive: (request: ReceivedRequest) => void = () => undefined;
  const { server, local } = await listening(input, (request) => {
    if (isDone(request)) tell(undefined);
    else receive(request);
  });
  return {
    address,
    /** The address on this machine that the public one must forward to. */
    local,
    listen: (to) => {
      receive = to;
    },
    done: async (steps) => {
      log(`Do these steps at the CRM, then open ${local}${donePath}:\n${steps.map(shown).join('\n')}`);
      return told;
    },
    close: async () => {
      server.close();
      await once(server, 'close');
    },
  } satisfies WebhookReceiver & { readonly local: string };
}
