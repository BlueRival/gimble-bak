import { describe, expect, it } from 'vitest';
import { suppressionLines } from './suppressions.mjs';

describe('suppressionLines', () => {
  it('finds each comment that switches a lint rule off or on, for either linter', () => {
    const off = ['oxlint', 'eslint'].map((linter) => `/* ${linter}-disable no-var */`);
    const next = `// ${'oxlint'}-disable-next-line no-var`;
    expect(suppressionLines(['run();', ...off, 'run();', next].join('\n'))).toEqual([2, 3, 5]);
  });

  it('lets code and other comments through', () => {
    expect(suppressionLines("// oxlint reads this file\nconst name = 'eslint';")).toEqual([]);
  });
});
