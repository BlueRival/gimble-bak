import { expect, test } from 'vitest';
import { allowedUrl } from '../../../src/runtime/hosts.js';

const allowed = ['api.example.com', '*.example.net'];

test.each(['https://api.example.com/v1?a=b', 'https://API.example.com/', 'https://a.b.example.net'])(
  '%s may receive credentials',
  (address) => {
    expect(allowedUrl(address, allowed)?.protocol).toBe('https:');
  },
);

test.each([
  'http://api.example.com/',
  'https://example.net/',
  'https://badexample.net/',
  'https://api.example.com.evil.test/',
  'https://evil.test/?api.example.com',
  'https://api.example.com@evil.test/',
  'https://user@api.example.com/',
  'https://:secret@api.example.com/',
  'https://evil-api.example.com/',
  'https://api.example.com:8443/',
  '/relative',
])('%s may not', (address) => {
  expect(allowedUrl(address, allowed)).toBeUndefined();
});
