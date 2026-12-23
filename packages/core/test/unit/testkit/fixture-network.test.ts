import { describe, expect, test } from 'vitest';
import { fixtureHeader, fixtureNetwork } from '../../../src/testkit/fixture-network.js';

const send = (fetch: typeof globalThis.fetch, file?: string) =>
  fetch('https://api.example.com/x', { headers: file === undefined ? {} : { [fixtureHeader]: file } });

describe('fixtureNetwork', () => {
  test('answers from the named file in order, then repeats its last response', async () => {
    const responses = [
      { status: 200, body: { a: 1 } },
      { status: 429, body: 'slow' },
    ];
    let now = 0;
    const network = fixtureNetwork({ 'v1/setup.json': responses }, 'x', () => (now += 5));
    const answers = [];
    for (let i = 0; i < 3; i += 1) {
      const response = await send(network.fetch, 'v1/setup.json');
      answers.push([response.status, await response.text()]);
    }
    expect(answers).toEqual([
      [200, '{"a":1}'],
      [429, 'slow'],
      [429, 'slow'],
    ]);
    expect(network.sent().map(({ file, at }) => [file, at])).toEqual([
      ['v1/setup.json', 5],
      ['v1/setup.json', 10],
      ['v1/setup.json', 15],
    ]);
  });

  test('answers a request without the header from the fallback file, with JSON as its content type', async () => {
    const network = fixtureNetwork({ call: [{ status: 201, body: { id: '1' } }] }, 'call', () => 0);
    const response = await send(network.fetch);
    expect([response.status, response.headers.get('content-type')]).toEqual([201, 'application/json']);
  });

  test('keeps the headers a response gives', async () => {
    const network = fixtureNetwork({ f: [{ status: 200, headers: { 'retry-after': '3' }, body: 'x' }] }, 'f', () => 0);
    expect((await send(network.fetch)).headers.get('retry-after')).toBe('3');
  });

  test('sends a response whose status forbids a body with no body, whatever the fixture gives', async () => {
    const network = fixtureNetwork({ f: [{ status: 204, body: '' }] }, 'f', () => 0);
    const response = await send(network.fetch);
    expect([response.status, await response.text()]).toEqual([204, '']);
  });

  test('answers 500 for a file with no fixture and names it once in missing', async () => {
    const network = fixtureNetwork({}, 'v1/contact/get.json', () => 0);
    await send(network.fetch, 'v1/fields/contact.json');
    await send(network.fetch, 'v1/fields/contact.json');
    expect([(await send(network.fetch)).status, network.missing()]).toEqual([
      500,
      ['v1/fields/contact.json', 'v1/contact/get.json'],
    ]);
  });
});
