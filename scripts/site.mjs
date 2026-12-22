// Checks the folder site/ against the format bluerival.com reads it in, so a release never sends a folder the website
// refuses. The format is specified in docs/oss-project-page.md in https://github.com/BlueRival/website (sections 1,
// 3, 5, 7 and 8); the schemas below follow src/oss/schema.ts there, which parses with the same `yaml` package.
import { parse } from 'yaml';
import { z } from 'zod';
import { emailSubjectFaults, markupFaults, wordingFaults } from './page-text.mjs';
import { softenedFaults } from './softened.mjs';

const line = z.string().min(1);
const unique = (items) => new Set(items).size === items.length;
const isAddress = (target) => /^[a-z][a-z0-9+.-]*:/i.test(target);
const inPublic = (target) => !target.startsWith('/') && !target.split('/').includes('..') && !target.includes('\\');
const asset = line.refine(
  (target) => (isAddress(target) ? target.startsWith('https://') && URL.canParse(target) : inPublic(target)),
  'a path inside public/ without .. and without / at its start, or an address that starts with https://',
);
const loads = { scripts: z.array(asset).optional(), styles: z.array(asset).optional() };
export const isLink = (target) =>
  target.startsWith('/') ? !target.startsWith('//') : target.startsWith('https://') && URL.canParse(target);
const href = line.refine(isLink, 'a path on the website that starts with /, or an address that starts with https://');
const pageName = z
  .string()
  .regex(/^[a-z][a-z0-9-]*$/, 'lower case letters, digits and hyphens, starting with a letter')
  .refine((name) => !['overview', '_assets'].includes(name), 'overview and _assets are never a further page');
const httpsAddress = z.url({ protocol: /^https$/ });
const categories = [
  'access',
  'accounting',
  'ai',
  'apis',
  'backup',
  'caching',
  'command-line',
  'configuration',
  'crm',
  'data',
  'databases',
  'design-systems',
  'file-systems',
  'location',
  'logging',
  'messaging',
  'networking',
  'releases',
  'running-apps',
  'testing',
];

const badge = z.strictObject({ text: line, picture: httpsAddress, href });
const projectFields = {
  schema: z.literal(2),
  name: z.string().regex(/^[A-Za-z][A-Za-z0-9-]*$/, 'letters, digits and hyphens, starting with a letter'),
  released: z.boolean(),
  early_access: z.boolean().optional(),
  categories: z.array(z.enum(categories)).min(1).refine(unique, 'a category is listed twice'),
  mascot: z.string().regex(/^[a-z][a-z0-9-]*$/, 'a code of the mascot catalog'),
  tag_line: line,
  summary: line,
  pronounced: line.optional(),
  repository: httpsAddress,
  license: line,
  first_released: z.int().optional(),
  requirements: z.record(line, line).optional(),
  pages: z.array(pageName).refine(unique, 'a page is listed twice').optional(),
  badges: z.array(badge).min(1).optional(),
  ...loads,
};
const npmPackage = z.strictObject({
  ...projectFields,
  type: z.literal('npm-package'),
  package: line.optional(),
  install_with: z.array(line).min(1).optional(),
});
const osPackage = z.strictObject({
  ...projectFields,
  type: z.literal('os-package'),
  package_repository: httpsAddress.optional(),
});
const projectSchema = z.discriminatedUnion('type', [npmPackage, osPackage]);

const hero = z.strictObject({
  title: line,
  lead: line,
  said: line.optional(),
  actions: z
    .array(z.strictObject({ text: line, href, primary: z.boolean().optional() }))
    .min(1)
    .optional(),
  after: line.optional(),
  contents: z
    .array(z.strictObject({ id: line, label: line.optional(), step: z.boolean().optional() }))
    .min(1)
    .optional(),
});
const further = { schema: z.literal(2), label: line, title: line, description: line, hero, ...loads };
const overviewSchema = z.strictObject({
  schema: z.literal(2),
  type: z.literal('overview'),
  title: line.optional(),
  description: line.optional(),
  hero: hero.optional(),
  ...loads,
});
const furtherSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...further, type: z.literal('content') }),
  z.strictObject({ ...further, type: z.literal('install') }),
  z.strictObject({ ...further, type: z.literal('compare') }),
  z.strictObject({
    ...further,
    type: z.literal('changelog'),
    columns: z.array(line).min(1),
    notes: z.array(line).optional(),
  }),
]);

const parseOrUndefined = (text) => {
  try {
    return parse(text);
  } catch {
    return undefined;
  }
};

const yamlFaults = (file, text, schema) => {
  let value;
  try {
    value = parse(text);
  } catch (error) {
    return [`${file}: not YAML: ${error instanceof Error ? error.message : String(error)}`];
  }
  const found = schema.safeParse(value);
  return found.success ? [] : [`${file}:\n${z.prettifyError(found.error)}`];
};

/** The files each page type reads besides page.yaml and public/ (sections 1 and 6). */
const typeFiles = {
  overview: ['overview.md', 'history.md'],
  content: ['page.md'],
  install: ['install.yaml', 'before.md', 'after.md'],
  compare: ['comparison.yaml', 'before.md', 'after.md'],
  changelog: ['changelog.json', 'before.md', 'after.md'],
};
// A page whose page.yaml is missing or names no type is reported by pageFaults; its files are not judged here.
const readsFile = (type, file) =>
  type === undefined ||
  file === 'page.yaml' ||
  file.startsWith('public/') ||
  (typeFiles[type] ?? []).includes(file) ||
  (type === 'overview' && /^examples\/[^/]+\.md$/.test(file));

const typeOf = (files, folder) => {
  const text = files.get(`pages/${folder}/page.yaml`);
  const value = text === undefined ? undefined : parseOrUndefined(text);
  return typeof value?.type === 'string' ? value.type : undefined;
};

const unknownFiles = (files) =>
  [...files.keys()]
    .filter((file) => file !== 'project.yaml' && !file.startsWith('public/'))
    .filter((file) => {
      const match = /^pages\/([^/]+)\/(.+)$/.exec(file);
      return match === null || !readsFile(typeOf(files, match[1]), match[2]);
    })
    .map((file) => `${file}: the format names no such file. Move it into a public/ folder or remove it.`);

const pageFolders = (paths) => [...new Set(paths.flatMap((file) => /^pages\/([^/]+)\//.exec(file)?.[1] ?? []))];

const pageFaults = (files, folders, listed) =>
  folders.flatMap((folder) => {
    const file = `pages/${folder}/page.yaml`;
    const text = files.get(file);
    if (text === undefined) return [`${file}: missing. Every page folder needs one.`];
    const known = folder === 'overview' || listed.includes(folder);
    const faults = known ? [] : [`pages/${folder}/: not listed in pages of project.yaml.`];
    return [...faults, ...yamlFaults(file, text, folder === 'overview' ? overviewSchema : furtherSchema)];
  });

const isDay = (day) => {
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
};

/** Section 8: one `## <version> - <yyyy-mm-dd>` per release, newest first, nothing before the first. */
export const historyFaults = (text) => {
  const lines = text.split('\n');
  const first = lines.findIndex((entry) => entry.startsWith('## '));
  if (first === -1) return ['no release heading'];
  const before = lines.slice(0, first).some((entry) => entry.trim() !== '');
  const headings = lines.filter((entry) => entry.startsWith('## '));
  const days = headings.map((heading) => /^## \S+ - (\d{4}-\d{2}-\d{2})$/.exec(heading)?.[1]);
  return [
    ...(before ? ['text before the first release heading'] : []),
    ...headings.flatMap((heading, index) => {
      const day = days[index];
      if (day === undefined) return [`"${heading}" is not written "## <version> - <yyyy-mm-dd>"`];
      if (!isDay(day)) return [`"${heading}": ${day} is not a day of the calendar`];
      return day > (days[0] ?? day) ? [`"${heading}" is later than the first release`] : [];
    }),
  ];
};

/** Section 7: every Markdown link is a path on the website that starts with /, or an https:// address. */
export const linkFaults = (text) =>
  [...text.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]*)[^)]*\)/g)]
    .map((match) => match[1] ?? '')
    .filter((target) => !isLink(target))
    .map((target) => `the link "${target}" is neither a path that starts with / nor an https:// address`);

// The website refuses a page with a paragraph longer than this, counted as the reader sees it (src/page-rules.ts).
const mostInParagraph = 260;
const isParagraph = (block) => block !== '' && !/^(?:#|[-*+] |\d+\. |\||<|>| {4})/.test(block);
const shownText = (block) =>
  block
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The website's rule for paragraphs: each holds at most 260 characters of text, as the page shows it. */
export const paragraphFaults = (text) =>
  text
    .replace(/^```[\s\S]*?^```/gm, '')
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(isParagraph)
    .map(shownText)
    .filter((paragraph) => paragraph.length > mostInParagraph)
    .map((paragraph) => `a paragraph has ${paragraph.length} characters: "${paragraph.slice(0, 70)}..."`);

const markdownFaults = (files, released) =>
  [...files].flatMap(([file, text]) => {
    if (!file.endsWith('.md') || file.includes('/public/')) return [];
    const history = file === 'pages/overview/history.md';
    const faults = [
      ...linkFaults(text),
      ...paragraphFaults(text),
      ...markupFaults(text),
      ...(history && released ? historyFaults(text) : []),
    ];
    if (history && !released) faults.push('a project not released has no history.md');
    return faults.map((fault) => `${file}: ${fault}`);
  });

// The website shows the text of every page file, the titles in the YAML files included.
const textFaults = (files) =>
  [...files]
    .filter(([file]) => /\.(?:md|ya?ml)$/.test(file) && !file.includes('/public/'))
    .flatMap(([file, text]) => [...softenedFaults(text), ...wordingFaults(text)].map((fault) => `${file}: ${fault}`));

const listedPages = (text) => {
  const found = projectSchema.safeParse(parseOrUndefined(text));
  return found.success
    ? { pages: found.data.pages ?? [], released: found.data.released }
    : { pages: [], released: false };
};

/**
 * Every problem the website would refuse the folder for, given its files as a map from the path inside site/ to
 * the text. An empty list means the folder passes.
 */
export const siteFaults = (files) => {
  const project = files.get('project.yaml');
  if (project === undefined) return ['project.yaml: missing.'];
  const projectProblems = yamlFaults('project.yaml', project, projectSchema);
  const { pages, released } = projectProblems.length === 0 ? listedPages(project) : { pages: [], released: false };
  const paths = [...files.keys()];
  const folders = pageFolders(paths);
  const missing = pages
    .filter((page) => !folders.includes(page))
    .map((page) => `pages/${page}/: listed in project.yaml, missing.`);
  const noOverview =
    folders.length > 0 && !folders.includes('overview')
      ? ['pages/: a project without pages/overview/ has no other page.']
      : [];
  return [
    ...projectProblems,
    ...unknownFiles(files),
    ...missing,
    ...noOverview,
    ...pageFaults(files, folders, pages),
    ...markdownFaults(files, released),
    ...textFaults(files),
    ...emailSubjectFaults(new Map([...files].filter(([file]) => file.endsWith('.md') && !file.includes('/public/')))),
  ];
};

/**
 * Checklist A5: every package's homepage is the project's home page or one of its pages, and site/ has that page.
 * `homepages` maps each package name to its homepage; `files` is the folder, as siteFaults takes it.
 */
export const homepageFaults = (files, homepages) => {
  const name = String(parse(files.get('project.yaml') ?? '')?.name ?? '').toLowerCase();
  const home = `https://bluerival.com/oss/${name}`;
  const folders = pageFolders([...files.keys()]);
  return Object.entries(homepages).flatMap(([pkg, homepage]) => {
    if (homepage === home) return [];
    const page = homepage.startsWith(`${home}/`) ? homepage.slice(home.length + 1) : undefined;
    if (page === undefined || page.includes('/'))
      return [`${pkg}: its homepage ${homepage} is not ${home} or a page under it.`];
    return folders.includes(page)
      ? []
      : [`${pkg}: its homepage ${homepage} names the page ${page}, which site/ does not have.`];
  });
};

/** The website shows the badges of the README, in the same order. `files` is the folder, as siteFaults takes it. */
export const badgeFaults = (files, readme) => {
  const inReadme = [...readme.matchAll(/^\[!\[([^\]]*)\]\(([^)]*)\)\]\(([^)]*)\)$/gm)];
  const inSite = parse(files.get('project.yaml') ?? '')?.badges ?? [];
  const same =
    inReadme.length === inSite.length &&
    inReadme.every(([, text, picture, href], index) => {
      const other = inSite[index];
      return other.text === text && other.picture === picture && other.href === href;
    });
  const names = inReadme.map(([, text]) => text).join(', ');
  return same ? [] : [`project.yaml: badges are not the badges of README.md, in the same order: ${names}.`];
};
