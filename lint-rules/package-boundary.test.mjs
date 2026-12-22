import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';
import { packageBoundary } from './package-boundary.mjs';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { ecmaVersion: 2025, sourceType: 'module' } });

const inCore = '/repo/packages/core/test/unit/runtime/http.test.ts';
const outside = (specifier) => ({ messageId: 'outside', data: { specifier } });

tester.run('package-boundary', packageBoundary, {
  valid: [
    { code: "import { x } from '../../../src/runtime/http.js';", filename: inCore },
    { code: "import { x } from './support.js';", filename: inCore },
    { code: "import { z } from 'zod';", filename: inCore },
    { code: "import { x } from '../../hubspot/src/a.js';", filename: '/repo/scripts/tool.mjs' },
  ],
  invalid: [
    {
      code: "import { x } from '../../../../hubspot/src/map.js';",
      filename: inCore,
      errors: [outside('../../../../hubspot/src/map.js')],
    },
    {
      code: "export { x } from '../../../../../scripts/a.mjs';",
      filename: inCore,
      errors: [outside('../../../../../scripts/a.mjs')],
    },
    {
      code: "export * from '../../core/dist/esm/index.js';",
      filename: '/repo/packages/hubspot/src/index.ts',
      errors: [outside('../../core/dist/esm/index.js')],
    },
    {
      code: "const m = await import('../../core/src/index.js');",
      filename: '/repo/packages/hubspot/src/index.ts',
      errors: [outside('../../core/src/index.js')],
    },
  ],
});
