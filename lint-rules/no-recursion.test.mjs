import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';
import { noRecursion } from './no-recursion.mjs';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { ecmaVersion: 2025, sourceType: 'module' } });

const recursion = (name) => ({ messageId: 'recursion', data: { name } });

tester.run('no-recursion', noRecursion, {
  valid: [
    'function sum(items) { let total = 0; for (const item of items) { total += item; } return total; }',
    'function first() { return second(); } function second() { return third(); } function third() { return 1; }',
    'function walk(node) { return node.walk(); }',
    'class Tree { walk(other) { return other.walk(); } }',
    'const outer = () => { const inner = () => 1; return inner(); };',
    'function run(start) { start(); } const start = () => run(() => 1);',
    'function poll(clock) { return clock.sleep(10).then(() => poll(clock)); }',
    'function listen(target) { target.addEventListener("ready", () => listen(target)); }',
    'function makeRetry() { return () => makeRetry(); }',
  ],
  invalid: [
    { code: 'function walk(node) { return walk(node.next); }', errors: [recursion('walk')] },
    { code: 'const walk = (node) => walk(node.next);', errors: [recursion('walk')] },
    { code: 'const walk = function (node) { return walk(node.next); };', errors: [recursion('walk')] },
    { code: 'class Tree { walk(node) { return this.walk(node.next); } }', errors: [recursion('walk')] },
    { code: 'const tree = { walk(node) { return this.walk(node.next); } };', errors: [recursion('walk')] },
    {
      code: 'function walk(node) { node.children.forEach((child) => walk(child)); }',
      errors: [recursion('walk')],
    },
    {
      code:
        'function isEven(n) { return n === 0 || isOdd(n - 1); } ' +
        'function isOdd(n) { return n !== 0 && isEven(n - 1); }',
      errors: [recursion('isEven'), recursion('isOdd')],
    },
    {
      code: 'function a() { b(); } function b() { c(); } function c() { a(); } function d() { a(); }',
      errors: [recursion('a'), recursion('b'), recursion('c')],
    },
  ],
});
