import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';
import { maxLineLength } from './max-line-length.mjs';

RuleTester.describe = describe;
RuleTester.it = it;

const comment = (length) => `// ${'x'.repeat(length - 3)}`;

new RuleTester().run('max-line-length', maxLineLength, {
  valid: [{ code: `${comment(120)}\nrun();`, options: [{ max: 120 }] }],
  invalid: [
    {
      code: `run();\n${comment(121)}\nrun();`,
      options: [{ max: 120 }],
      errors: [{ messageId: 'long', data: { length: '121', max: '120' }, line: 2 }],
    },
  ],
});
