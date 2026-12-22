import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';
import { injectedOnly } from './injected-only.mjs';

RuleTester.describe = describe;
RuleTester.it = it;

const refused = (code, messageId) => ({ code, errors: [{ messageId }] });

new RuleTester().run('injected-only', injectedOnly, {
  valid: ['clock.now();', 'new Date(clock.now());', 'Date.parse(text);', 'Math.round(value);'],
  invalid: [refused('Date.now();', 'clock'), refused('new Date();', 'clock'), refused('Math.random();', 'random')],
});
