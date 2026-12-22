import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { badgeFaults, historyFaults, homepageFaults, linkFaults, paragraphFaults, siteFaults } from './site.mjs';

const project = [
  'schema: 2',
  'name: demo',
  'type: npm-package',
  'released: true',
  'categories: [crm]',
  'mascot: gibbon',
  'tag_line: A tag line.',
  'summary: A summary.',
  'repository: https://github.com/example/demo',
  'license: MIT',
  '',
].join('\n');
const overview = 'schema: 2\ntype: overview\n';
const history = '## 1.0.1 - 2026-02-02\n\n- Fixed.\n\n## 1.0.0 - 2026-02-01\n';
const folder = (changes = {}) =>
  new Map(
    Object.entries({
      'project.yaml': project,
      'pages/overview/page.yaml': overview,
      'pages/overview/history.md': history,
      ...changes,
    }).filter(([, text]) => text !== undefined),
  );

describe('siteFaults', () => {
  it('passes a folder that follows the format', () => {
    expect(
      siteFaults(folder({ 'pages/overview/examples/1-use.md': '[Docs](/oss/demo)\n', 'public/a.svg': '' })),
    ).toEqual([]);
  });

  it('refuses a file the format does not name, such as a stray file in a page folder', () => {
    expect(siteFaults(folder({ 'pages/overview/notes.txt': '', 'README.md': '' }))).toEqual([
      'pages/overview/notes.txt: the format names no such file. Move it into a public/ folder or remove it.',
      'README.md: the format names no such file. Move it into a public/ folder or remove it.',
    ]);
  });

  it('applies the page rules of the website to the text of every page', () => {
    const mail = '<a href="mailto:x@example.com?subject=Demo">Write</a>';
    expect(
      siteFaults(
        folder({
          'pages/overview/page.yaml': `${overview}# Call 555-123-4567\n`,
          'pages/overview/overview.md': `# Demo\n\n${mail}\n`,
          'pages/overview/examples/1-use.md': `${mail}\n`,
        }),
      ),
    ).toEqual([
      'pages/overview/overview.md: has the main heading "# Demo"; use ## and smaller',
      'pages/overview/page.yaml: shows the phone number "555-123-4567"',
      'two or more email links have the subject "Demo"',
    ]);
  });

  it('refuses a missing project.yaml and a page folder without page.yaml', () => {
    expect(siteFaults(folder({ 'project.yaml': undefined }))).toEqual(['project.yaml: missing.']);
    expect(siteFaults(folder({ 'pages/overview/page.yaml': undefined }))).toEqual([
      'pages/overview/page.yaml: missing. Every page folder needs one.',
    ]);
  });

  it('refuses a field the schema of project.yaml or page.yaml does not know', () => {
    const faults = siteFaults(
      folder({ 'project.yaml': `${project}colour: red\n`, 'pages/overview/page.yaml': `${overview}label: Home\n` }),
    );
    expect(faults.join('\n')).toMatch(/project\.yaml:[\s\S]*colour/);
    expect(faults.join('\n')).toMatch(/pages\/overview\/page\.yaml:[\s\S]*label/);
  });

  it('refuses a further page that project.yaml does not list, and a listed page that is missing', () => {
    const page =
      'schema: 2\ntype: content\nlabel: Guide\ntitle: Guide\ndescription: A guide.\nhero: { title: Guide, lead: How. }\n';
    expect(siteFaults(folder({ 'pages/guide/page.yaml': page, 'pages/guide/page.md': '' }))).toEqual([
      'pages/guide/: not listed in pages of project.yaml.',
    ]);
    expect(siteFaults(folder({ 'project.yaml': `${project}pages: [guide]\n` }))).toEqual([
      'pages/guide/: listed in project.yaml, missing.',
    ]);
  });

  it('refuses history.md in a project not released', () => {
    expect(siteFaults(folder({ 'project.yaml': project.replace('released: true', 'released: false') }))).toEqual([
      'pages/overview/history.md: a project not released has no history.md',
    ]);
  });

  it('passes the folder site/ of this repository', () => {
    const output = execFileSync('node', [path.join(import.meta.dirname, 'check-site.mjs')], { encoding: 'utf8' });
    expect(output).toBe('');
  });
});

describe('historyFaults', () => {
  it('refuses a heading written another way, text before the first release, and no release at all', () => {
    expect(historyFaults('Intro\n## 1.0.0 (2026-02-01)\n')).toEqual([
      'text before the first release heading',
      '"## 1.0.0 (2026-02-01)" is not written "## <version> - <yyyy-mm-dd>"',
    ]);
    expect(historyFaults('- nothing\n')).toEqual(['no release heading']);
  });

  it('refuses a day that is not on the calendar and a release later than the first', () => {
    expect(historyFaults('## 1.0.1 - 2026-02-31\n## 1.0.0 - 2026-01-01\n')).toEqual([
      '"## 1.0.1 - 2026-02-31": 2026-02-31 is not a day of the calendar',
    ]);
    expect(historyFaults('## 1.0.1 - 2026-02-01\n## 1.0.2 - 2026-03-01\n')).toEqual([
      '"## 1.0.2 - 2026-03-01" is later than the first release',
    ]);
  });
});

describe('linkFaults', () => {
  it('accepts a path on the website and an https address, and refuses the rest', () => {
    expect(linkFaults('[a](/oss) [b](https://example.com "t") ![c](d.svg)')).toEqual([]);
    expect(linkFaults('[a](#top) [b](guide) [c](http://x.test) [d](//x.test)')).toEqual([
      'the link "#top" is neither a path that starts with / nor an https:// address',
      'the link "guide" is neither a path that starts with / nor an https:// address',
      'the link "http://x.test" is neither a path that starts with / nor an https:// address',
      'the link "//x.test" is neither a path that starts with / nor an https:// address',
    ]);
  });
});

describe('siteFaults and softened numbers', () => {
  it('refuses a softened number in any Markdown or YAML file of a page', () => {
    const files = new Map([
      ['project.yaml', 'released: false\n'],
      ['pages/overview/page.yaml', 'title: Nearly 3 times faster\n'],
      ['pages/overview/overview.md', 'It is about 2 times faster.\n'],
    ]);
    expect(siteFaults(files).filter((fault) => fault.includes('softens'))).toEqual([
      'pages/overview/page.yaml: "Nearly 3" softens a number or a date',
      'pages/overview/overview.md: "about 2" softens a number or a date',
    ]);
  });
});

describe('badges', () => {
  const badge = (text) => `  - text: ${text}\n    picture: https://example.com/${text}.svg\n    href: /oss/demo\n`;
  const shown = (text) => `[![${text}](https://example.com/${text}.svg)](/oss/demo)`;
  const withBadges = (yaml) => folder({ 'project.yaml': `${project}badges:\n${yaml}` });

  it('accepts a list of badges, and refuses a picture from public/ or an empty list', () => {
    expect(siteFaults(withBadges(badge('CI')))).toEqual([]);
    expect(siteFaults(withBadges(badge('CI').replace('https://example.com/', ''))).join('\n')).toMatch(/picture/);
    expect(siteFaults(folder({ 'project.yaml': `${project}badges: []\n` })).join('\n')).toMatch(/badges/);
  });

  it('accepts the badges of the README in the same order', () => {
    const files = withBadges(badge('CI') + badge('npm'));
    expect(badgeFaults(files, `# demo\n\n${shown('CI')}\n${shown('npm')}\n`)).toEqual([]);
  });

  it('refuses a list that lacks a badge of the README or has another order', () => {
    const fault = 'project.yaml: badges are not the badges of README.md, in the same order: CI, npm.';
    const readme = `${shown('CI')}\n${shown('npm')}\n`;
    expect(badgeFaults(folder(), readme)).toEqual([fault]);
    expect(badgeFaults(withBadges(badge('npm') + badge('CI')), readme)).toEqual([fault]);
  });
});

describe('homepageFaults', () => {
  const page = (name) => ({ [`pages/${name}/page.yaml`]: '' });
  const pages = folder({ ...page('alpha'), 'project.yaml': `${project}pages: [alpha]\n` });

  it('accepts the home page and a page of the project that site/ has', () => {
    const homes = { demo: 'https://bluerival.com/oss/demo', '@demo/alpha': 'https://bluerival.com/oss/demo/alpha' };
    expect(homepageFaults(pages, homes)).toEqual([]);
  });

  it('refuses a page that site/ does not have, and an address outside the project', () => {
    const homes = {
      '@demo/beta': 'https://bluerival.com/oss/demo/beta',
      '@demo/gamma': 'https://example.com/demo',
      '@demo/delta': 'https://bluerival.com/oss/other',
    };
    expect(homepageFaults(pages, homes)).toEqual([
      '@demo/beta: its homepage https://bluerival.com/oss/demo/beta names the page beta, which site/ does not have.',
      '@demo/gamma: its homepage https://example.com/demo is not https://bluerival.com/oss/demo or a page under it.',
      '@demo/delta: its homepage https://bluerival.com/oss/other is not https://bluerival.com/oss/demo or a page under it.',
    ]);
  });
});

describe('paragraphFaults', () => {
  const words = (count) => Array.from({ length: count }, () => 'word').join(' ');

  it('counts the text a reader sees: link text without its address, code without backticks', () => {
    const shown = `${words(48)} [a link](https://example.com/${'x'.repeat(200)}) \`code\`.`;
    expect(paragraphFaults(shown)).toEqual([]);
    expect(paragraphFaults(`## A heading\n\n${words(52)}\nword word.\n`)).toEqual([
      'a paragraph has 270 characters: "word word word word word word word word word word word word word word ..."',
    ]);
  });

  it('judges paragraphs only, not headings, lists, tables, code blocks or HTML', () => {
    const long = words(60);
    const blocks = [
      `## ${long}`,
      `- ${long}`,
      `1. ${long}`,
      `| ${long} |`,
      `\`\`\`\n${long}\n\`\`\``,
      `<div>${long}</div>`,
    ];
    expect(paragraphFaults(blocks.join('\n\n'))).toEqual([]);
  });
});
