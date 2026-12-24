import { z } from 'zod';
import { fail } from '../contract/outcome.js';
import type { ErrorCode } from '../model/errors.js';
import { parseJson } from '../runtime/parse.js';
import { listConnections } from './connections.js';
import type { AppContext, Caller, Ended, ShownStep } from './context.js';
import { receive } from './incoming.js';
import { disconnectAll } from './watches.js';
import { answerSetup, beginSetup, readSetup, StartRequest } from './setups.js';

const statuses: Partial<Record<ErrorCode, number>> = {
  validation_failed: 422,
  auth_required: 401,
  permission_denied: 403,
  not_found: 404,
  internal: 500,
};
const otherStatus = 502;
const pageSize = 100;

const noCaller = fail('auth_required', 'Sign in to the application first.');
const otherSite = fail('permission_denied', 'This request came from another site.');
const noRoute = fail('not_found', 'There is no such address.');
const unreadable = fail('validation_failed', 'The body of this request is not what this address takes.');

/** An answer that no cache keeps. */
const answer = (status: number, body: object) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

function reply(ended: Ended<object>): Response {
  if (ended.ok) return answer(200, ended.value);
  const { code, message, retryable, issues, reference } = ended.error;
  return answer(statuses[code] ?? otherStatus, { code, message, retryable, issues, reference });
}

/** One request, once it is known who sends it and that it comes from the application's own pages. */
interface Asked {
  readonly ctx: AppContext;
  readonly caller: Caller;
  readonly request: Request;
  readonly query: URLSearchParams;
  /** The part of the path after the name of the route. */
  readonly id: string;
}

const Answers = z.record(z.string(), z.string()).readonly();

async function started({ ctx, caller, request }: Asked): Promise<Response> {
  const asked = parseJson(await request.text(), StartRequest);
  return reply(asked.ok ? await beginSetup(ctx, caller, asked.value) : unreadable);
}

async function answered({ ctx, caller, request, id: setupId }: Asked): Promise<Response> {
  const answers = parseJson(await request.text(), Answers);
  return reply(answers.ok ? await answerSetup(ctx, caller, { setupId, answers: answers.value }) : unreadable);
}

async function listed({ ctx, caller: { owner }, query }: Asked): Promise<Response> {
  const after = query.get('after');
  const connections = await listConnections(ctx, { owner, limit: pageSize, ...(after === null ? {} : { after }) });
  return answer(200, { connections });
}

/** Where the browser goes after a sign-in: the page of the application, told what came of it. */
function back({ input }: AppContext, ended: Ended<ShownStep>): Response {
  const to = new URL(input.returnTo);
  if (!ended.ok) to.searchParams.set('error', ended.error.code);
  else if (ended.value.kind === 'ready') to.searchParams.set('connection', ended.value.connectionId);
  else to.searchParams.set('setup', ended.value.setupId);
  const headers = { location: to.href, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };
  return new Response(null, { status: 303, headers });
}

async function cameBack({ ctx, caller, query }: Asked): Promise<Response> {
  const answers = Object.fromEntries(query);
  return back(ctx, await answerSetup(ctx, caller, { setupId: query.get('state') ?? '', answers }));
}

async function disconnected({ ctx, caller: { owner }, query, id: connectionId }: Asked): Promise<Response> {
  const ended = await disconnectAll(ctx, { owner, connectionId }, query.get('force') === 'true');
  return ended.ok ? answer(200, {}) : reply(ended);
}

const routes: readonly (readonly [method: string, path: RegExp, run: (asked: Asked) => Promise<Response>])[] = [
  ['POST', /^\/setups()$/, started],
  ['GET', /^\/setups\/([\w-]+)$/, async ({ ctx, caller, id }) => reply(await readSetup(ctx, caller, id))],
  ['POST', /^\/setups\/([\w-]+)$/, answered],
  ['GET', /^\/callback()$/, cameBack],
  ['GET', /^\/connections()$/, listed],
  ['DELETE', /^\/connections\/([\w-]+)$/, disconnected],
];

interface Place {
  readonly own: URL;
  /** The part of the address after `publicUrl`, or an empty text for an address that is not under it. */
  readonly path: string;
  readonly query: URLSearchParams;
}

function placeOf({ input }: AppContext, { url }: Request): Place {
  const own = new URL(input.publicUrl);
  const { pathname, searchParams: query } = new URL(url);
  const base = own.pathname === '/' ? '' : own.pathname;
  return { own, query, path: pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : '' };
}

function find(method: string, path: string) {
  return routes.flatMap(([own, pattern, run]) => {
    const id = own === method ? pattern.exec(path)?.[1] : undefined;
    return id === undefined ? [] : [{ run, id }];
  })[0];
}

/** Whether a CRM reports changes, to an application that takes them. */
const isReport = ({ input }: AppContext, method: string, path: string) =>
  method === 'POST' && path === '/changes' && input.onChanges !== undefined;

/** Answers one request. The address comes from the settings, never from a header, which the sender can choose. */
export async function handle(ctx: AppContext, request: Request, caller: Caller | undefined): Promise<Response> {
  const { own, path, query } = placeOf(ctx, request);
  const { method } = request;
  if (isReport(ctx, method, path)) return receive(ctx, request);
  const matched = find(method, path);
  if (matched === undefined) return reply(noRoute);
  if (caller === undefined) return matched.run === cameBack ? back(ctx, noCaller) : reply(noCaller);
  if (method !== 'GET' && request.headers.get('origin') !== own.origin) return reply(otherSite);
  return matched.run({ ctx, caller, request, query, id: matched.id });
}
