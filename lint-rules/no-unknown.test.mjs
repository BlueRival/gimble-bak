import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';
import { noUnknown } from './no-unknown.mjs';

RuleTester.describe = describe;
RuleTester.it = it;

const ts = (code) => ({ code, filename: 'file.ts' });
const refused = (code) => ({ ...ts(code), errors: [{ messageId: 'unknown' }] });

new RuleTester().run('no-unknown', noUnknown, {
  valid: [
    ts("// unknown\nconst text: string = 'unknown';"),
    ts('try { run(); } catch (error: unknown) { report(error); }'),
    ts('run().catch((error: unknown) => { report(error); });'),
  ],
  invalid: [
    refused('function read(value: unknown): void {}'),
    refused('const list: readonly unknown[] = [];'),
    refused('run().then((value: unknown) => { report(value); });'),
  ],
});
