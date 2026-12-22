import { describe, expect, it } from 'vitest';
import { emailSubjectFaults, markupFaults, wordingFaults } from './page-text.mjs';

describe('wordingFaults', () => {
  it('refuses a phone number, written out or as a tel: link', () => {
    expect(wordingFaults('Call 555-123-4567 or 555.123.4567.')).toEqual([
      'shows the phone number "555-123-4567"',
      'shows the phone number "555.123.4567"',
    ]);
    expect(wordingFaults('[Call us](tel:5551234567)')).toEqual(['shows the phone number "tel:5551234567"']);
  });

  it('refuses text that explains what a link or a button does', () => {
    expect(wordingFaults('The link opens the guide, which opens in a new tab.')).toEqual([
      '"link opens" explains what a button or a link does',
      '"opens in a new" explains what a button or a link does',
    ]);
  });

  it('refuses qBasic with a capital Q', () => {
    expect(wordingFaults('Runs QBasic and QBASIC.')).toEqual([
      'writes "QBasic" with a capital Q',
      'writes "QBASIC" with a capital Q',
    ]);
  });

  it('lets plain text through', () => {
    expect(wordingFaults('Version 2026.12.21 runs qBasic. Open the guide.')).toEqual([]);
  });
});

describe('markupFaults', () => {
  it('refuses a main heading, because the page gives its own', () => {
    expect(markupFaults('# Salesforce\n\nText.\n\n## Setup')).toEqual([
      'has the main heading "# Salesforce"; use ## and smaller',
    ]);
  });

  it('refuses a code block in a language the website does not color', () => {
    expect(markupFaults('```ts\nconst a = 1;\n```\n\n```\nplain\n```')).toEqual([
      'a code block is in "ts"; the website colors javascript, shell, markup and basic',
      'a code block is in ""; the website colors javascript, shell, markup and basic',
    ]);
  });

  it('lets through the colored languages, a label after the language, and website parts', () => {
    const text = '```javascript Example\n# not a heading\n```\n\n```shell\nnpm i\n```\n\n```oss-facts\nitems: []\n```';
    expect(markupFaults(text)).toEqual([]);
  });

  it('refuses a link that sets its own target', () => {
    expect(markupFaults('<a href="https://example.com" target="_blank">Example</a>')).toEqual([
      'a link sets target itself; the website marks links to other websites',
    ]);
  });

  it('refuses an email link without a subject', () => {
    expect(
      markupFaults('<a href="mailto:team@example.com">Write</a> or <a href="mailto:team@example.com?subject=">us</a>.'),
    ).toEqual([
      'the email link "mailto:team@example.com" has no subject',
      'the email link "mailto:team@example.com?subject=" has no subject',
    ]);
  });
});

describe('emailSubjectFaults', () => {
  it('refuses two email links with the same subject anywhere in the folder', () => {
    const files = new Map([
      ['pages/a/page.md', '<a href="mailto:x@example.com?subject=Gimble%20setup">Write</a>'],
      [
        'pages/b/page.md',
        '<a href="mailto:x@example.com?subject=Gimble%20setup">Write</a> <a href="mailto:x@example.com?subject=Other">Ask</a>',
      ],
    ]);
    expect(emailSubjectFaults(files)).toEqual(['two or more email links have the subject "Gimble setup"']);
  });
});
