import { describe, expect, it } from 'vitest';
import { json, mockFetch } from '@gimble/server/testkit';

describe('mockFetch', () => {
  it('records each request and answers with the reply for it', async () => {
    const network = mockFetch((request, index) => json(200, { path: request.url.pathname, index }));
    const response = await network.fetch('https://api.example.com/a?b=1', { method: 'POST', body: '{"x":1}' });
    expect(await response.json()).toEqual({ path: '/a', index: 0 });
    expect(network.sent).toMatchObject([{ method: 'POST', body: '{"x":1}', redirect: 'follow' }]);
    expect(network.sent[0]?.url.searchParams.get('b')).toBe('1');
  });

  it('throws an error reply, as a network failure does', async () => {
    const network = mockFetch(() => new Error('connection reset'));
    await expect(network.fetch('https://api.example.com/')).rejects.toThrow('connection reset');
  });

  it('rejects a never reply whose request was aborted before it was answered', async () => {
    const network = mockFetch(() => 'never');
    const controller = new AbortController();
    const pending = network.fetch('https://api.example.com/', { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow('aborted');
  });

  it('rejects a never reply when the request is aborted while it waits', async () => {
    const network = mockFetch(() => 'never');
    const controller = new AbortController();
    const pending = network.fetch('https://api.example.com/', { signal: controller.signal });
    // The mock runs in memory: once the event loop turns, the request is waiting for its abort.
    await new Promise(setImmediate);
    controller.abort();
    await expect(pending).rejects.toThrow('aborted');
  });

  it('sends json with the given status and headers', async () => {
    const response = json(429, { error: 'slow down' }, { 'retry-after': '2' });
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('2');
  });
});
