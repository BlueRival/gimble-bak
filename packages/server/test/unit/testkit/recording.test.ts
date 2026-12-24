import { describe, expect, test } from 'vitest';
import { json, mockFetch } from '../../../src/testkit/mock-fetch.js';
import { recordingFetch } from '../../../src/testkit/recording.js';

const answering = (response: () => Response) => mockFetch(() => response());

describe('recordingFetch', () => {
  test('keeps the request and the response of each exchange, JSON bodies as JSON', async () => {
    const network = answering(() => json(201, { id: 'c-1' }, { 'retry-after': '2' }));
    const recording = recordingFetch(network.fetch);
    await recording.fetch('https://api.example.com/companies?limit=10&after=x', {
      method: 'POST',
      body: JSON.stringify({ name: 'Example Ltd' }),
    });
    expect(recording.take()).toEqual([
      {
        request: {
          method: 'POST',
          url: 'https://api.example.com/companies',
          query: { limit: '10', after: 'x' },
          body: { name: 'Example Ltd' },
        },
        response: { status: 201, headers: expect.objectContaining({ 'retry-after': '2' }), body: { id: 'c-1' } },
      },
    ]);
  });

  test('leaves out an empty request body and an absent query', async () => {
    const recording = recordingFetch(answering(() => json(200, {})).fetch);
    await recording.fetch('https://api.example.com/companies/c-1');
    const [exchange] = recording.take();
    expect(exchange?.request).toEqual({ method: 'GET', url: 'https://api.example.com/companies/c-1' });
  });

  test('keeps a body that is not JSON as text, and an empty response body as empty text', async () => {
    const recording = recordingFetch(answering(() => new Response('', { status: 200 })).fetch);
    await recording.fetch('https://api.example.com/upload', { method: 'PUT', body: 'plain words' });
    const [exchange] = recording.take();
    expect(exchange?.request.body).toBe('plain words');
    expect(exchange?.response.body).toBe('');
  });

  test('drops the set-cookie header of a response', async () => {
    const headers = { 'set-cookie': 'session=s-1', 'x-request-id': 'r-1' };
    const recording = recordingFetch(answering(() => json(200, {}, headers)).fetch);
    await recording.fetch('https://api.example.com/me');
    const [exchange] = recording.take();
    expect(exchange?.response.headers).not.toHaveProperty('set-cookie');
    expect(exchange?.response.headers).toHaveProperty('x-request-id', 'r-1');
  });

  test('gives the exchanges since the last take, oldest first, and forgets them', async () => {
    const recording = recordingFetch(mockFetch((_, index) => json(200, { index })).fetch);
    await recording.fetch('https://api.example.com/a');
    await recording.fetch('https://api.example.com/b');
    expect(recording.take().map(({ response }) => response.body)).toEqual([{ index: 0 }, { index: 1 }]);
    expect(recording.take()).toEqual([]);
    await recording.fetch('https://api.example.com/c');
    expect(recording.take().map(({ request }) => request.url)).toEqual(['https://api.example.com/c']);
  });

  test('hands back a response whose body the caller can still read', async () => {
    const recording = recordingFetch(answering(() => json(200, { id: 'c-1' })).fetch);
    const response = await recording.fetch('https://api.example.com/companies/c-1');
    expect(await response.json()).toEqual({ id: 'c-1' });
  });

  test('records nothing when the request fails, and passes the failure on', async () => {
    const recording = recordingFetch(mockFetch(() => new Error('The network is down.')).fetch);
    await expect(recording.fetch('https://api.example.com/me')).rejects.toThrow('The network is down.');
    expect(recording.take()).toEqual([]);
  });

  test.each([
    ['an answer with a token', '', { access_token: 'a-2' }],
    ['a request with a refresh token', 'grant_type=refresh_token&refresh_token=r-1', { error: 'invalid_grant' }],
    ['a request with a client secret', '{"client_secret":"s-1"}', {}],
  ])('never keeps %s', async (_, body, answer) => {
    const recording = recordingFetch(answering(() => json(200, answer)).fetch);
    await recording.fetch('https://login.example.com/token', { method: 'POST', body });
    expect(recording.take()).toEqual([]);
  });
});
