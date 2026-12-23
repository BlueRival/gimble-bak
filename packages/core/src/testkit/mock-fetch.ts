export interface Sent {
  readonly url: URL;
  readonly method: string;
  readonly headers: Headers;
  readonly body: string;
  readonly redirect: Request['redirect'];
}

export interface MockFetch {
  readonly fetch: typeof globalThis.fetch;
  /** Every request so far, oldest first. */
  readonly sent: readonly Sent[];
}

type Reply = Response | Error | 'never';

/** A network that answers each request with what `answer` returns. 'never' answers only when the request is aborted. */
export function mockFetch(answer: (request: Sent, index: number) => Reply | Promise<Reply>): MockFetch {
  const sent: Sent[] = [];
  return {
    sent,
    fetch: async (input, init) => {
      const request = new Request(input, init);
      const entry = {
        url: new URL(request.url),
        method: request.method,
        headers: request.headers,
        body: await request.text(),
        redirect: request.redirect,
      };
      sent.push(entry);
      const reply = await answer(entry, sent.length - 1);
      if (reply === 'never')
        return new Promise((_, reject) => {
          onAbort(init?.signal, reject);
        });
      if (reply instanceof Error) throw reply;
      return reply;
    },
  };
}

function onAbort(signal: AbortSignal | null | undefined, reject: (reason: Error) => void): void {
  const aborted = (): void => {
    reject(new Error('The request was aborted.'));
  };
  if (signal?.aborted === true) aborted();
  else signal?.addEventListener('abort', aborted);
}

export const json = (status: number, body: object, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers });
