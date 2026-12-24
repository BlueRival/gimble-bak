import { expect, test } from 'vitest';
import { normalizeDomain, normalizeEmail, normalizeName, phoneDigits } from '../../../src/fields/normalize.js';

test('emails compare without case or surrounding spaces', () => {
  expect(normalizeEmail(' Pat.Lee@Example.COM ')).toBe('pat.lee@example.com');
});

test('phones compare by digits only', () => {
  expect(phoneDigits('+1 (555) 010-0100')).toBe('15550100100');
  expect(phoneDigits('none')).toBe('');
});

test.each([
  'example.com',
  'WWW.Example.com',
  'https://www.example.com/',
  ' http://example.com:8080/about?x=1#top ',
  'example.com?ref=www.other.test',
])('the domain of %s is example.com', (text) => {
  expect(normalizeDomain(text)).toBe('example.com');
});

test('a domain keeps its subdomain, and www only counts as a whole first label', () => {
  expect(normalizeDomain('https://shop.example.com')).toBe('shop.example.com');
  expect(normalizeDomain('wwwhere.example.com')).toBe('wwwhere.example.com');
});

test('names compare exactly after trimming', () => {
  expect(normalizeName('  Acme  Corp ')).toBe('Acme  Corp');
});
