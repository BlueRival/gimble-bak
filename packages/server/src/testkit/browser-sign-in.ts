import { once } from 'node:events';
import { createServer } from 'node:http';
import { z } from 'zod';

/** A sign-in that a person does in a browser. */
export interface BrowserSignIn {
  /** Where the CRM sends the browser back to. It is registered with the operator's app at the CRM. */
  readonly returnUrl: string;
  /** Has the person sign in at `url`, and gives the parameters the browser brings back. */
  readonly authorize: (url: string) => Promise<Readonly<Record<string, string>>>;
}

export interface BrowserSignInInput {
  /** The port on this machine that the browser returns to. 0 takes a free one. */
  readonly port: number;
  /** Receives the address to open. Absent means console.log. */
  readonly log?: (line: string) => void;
}

const path = '/callback';
const Address = z.object({ port: z.number() });

/**
 * Waits on this machine for the browser to come back from one sign-in. It logs the address to open and never what the
 * browser brings back, because that holds the sign-in code.
 */
export async function browserSignIn({ port, log = console.log }: BrowserSignInInput): Promise<BrowserSignIn> {
  const { promise, resolve } = Promise.withResolvers<Readonly<Record<string, string>>>();
  const server = createServer((request, response) => {
    const url = new URL(String(request.url), 'http://localhost');
    if (url.pathname !== path) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'content-type': 'text/plain', connection: 'close' });
    response.end('Gimble has the answer of the sign-in. You can close this page.');
    server.close();
    resolve(Object.fromEntries(url.searchParams));
  });
  server.listen(port, 'localhost');
  await once(server, 'listening');
  const { port: listening } = Address.parse(server.address());
  return {
    returnUrl: `http://localhost:${String(listening)}${path}`,
    authorize: async (url) => {
      log(`Open this address in a browser and sign in to the test account:\n${url}`);
      return promise;
    },
  };
}
