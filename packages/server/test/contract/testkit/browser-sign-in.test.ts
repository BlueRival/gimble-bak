import { get } from 'node:http';
import { text } from 'node:stream/consumers';
import { expect, test, vi } from 'vitest';
import { browserSignIn } from '../../../src/testkit/browser-sign-in.js';
import { runLive } from '../../../src/testkit/live-connection.js';
import { httpConnector } from '../../testkit/http-connector.js';

const page = 'https://login.example.com/?state=s-1';

/** Opens an address of this machine, as the browser does. */
async function visit(url: string) {
  const { promise, resolve, reject } = Promise.withResolvers<{ status: number | undefined; body: string }>();
  get(url, (response) => {
    text(response).then((body) => {
      resolve({ status: response.statusCode, body });
    }, reject);
  }).on('error', reject);
  return promise;
}

test('gives what the browser brings back, after it said which page to open', async () => {
  const lines: string[] = [];
  const signIn = await browserSignIn({ port: 0, log: (line) => lines.push(line) });
  expect(new URL(signIn.returnUrl).hostname).toBe('localhost');
  const waiting = signIn.authorize(page);
  const icon = await visit(new URL('/favicon.ico', signIn.returnUrl).href);
  const back = await visit(`${signIn.returnUrl}?code=c-1&state=s-1`);
  expect(await waiting).toEqual({ code: 'c-1', state: 's-1' });
  expect([icon.status, back.status]).toEqual([404, 200]);
  expect(lines.join('\n')).toContain(page);
  expect(`${lines.join('\n')}${back.body}`).not.toContain('c-1');
});

test('says that the port is taken, and logs to the console when no log is given', async () => {
  const log = vi.spyOn(console, 'log').mockReturnValue(undefined);
  const first = await browserSignIn({ port: 0 });
  const port = Number(new URL(first.returnUrl).port);
  await expect(browserSignIn({ port, log: () => undefined })).rejects.toThrow('EADDRINUSE');
  const waiting = first.authorize(page);
  await visit(`${first.returnUrl}?error=access_denied`);
  expect(await waiting).toEqual({ error: 'access_denied' });
  expect(log).toHaveBeenCalledWith(expect.stringContaining(page));
  log.mockRestore();
});

const network: typeof globalThis.fetch = async (input) => {
  const { pathname } = new URL(new Request(input).url);
  return Promise.resolve(Response.json(pathname === '/token' ? { access_token: 'a-1', tenant: 't-1' } : []));
};
const live = { connector: httpConnector(), options: {}, inputs: {}, seed: 7, fetch: network, log: () => undefined };

test('runLive signs in through the browser with the address it returns to', async () => {
  const opened: URL[] = [];
  const signIn = {
    returnUrl: 'http://localhost:8765/callback',
    authorize: async (url: string) => {
      opened.push(new URL(url));
      return Promise.resolve({ code: 'c-1', state: new URL(url).searchParams.get('state') ?? '' });
    },
  };
  const report = await runLive({ ...live, signIn });
  expect(report.ok).toBe(true);
  expect(opened.map(({ hostname }) => hostname)).toEqual(['login.example.com']);
});

test('runLive refuses to record a run that signs in through the browser, and opens nothing', async () => {
  const signIn = { returnUrl: 'http://localhost:8765/callback', authorize: () => Promise.reject(new Error('opened')) };
  const report = await runLive({ ...live, signIn, fixtures: '/nowhere' });
  expect(report).toEqual({ ok: false, message: expect.stringContaining('cannot be recorded') });
});
