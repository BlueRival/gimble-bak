import { expect, test } from 'vitest';
import { repeatedPage } from '../../../src/testkit/repeated-page.js';

const sent = (path: string) => ({
  method: 'GET',
  url: new URL(path, 'https://api.example.com'),
  headers: new Headers(),
  body: '',
  redirect: 'manual' as const,
});
const given = ['views', 'page', 'record'].map((body) => ({ status: 200, body }));

test('answers by the address without its query, by turn for an address that is new, and then fails', () => {
  const answer = repeatedPage([sent('/views'), sent('/page?page=1'), sent('/record')], given);
  const asked = ['/page?page=2', '/record', '/page?page=3', '/next', '/views'];
  expect(asked.map((path) => answer(sent(path)).body)).toEqual(['page', 'record', 'page', 'views', 'views']);
  const more = Array.from({ length: 26 }, () => answer(sent('/page')).status);
  expect(more.slice(-2)).toEqual([200, 500]);
});
