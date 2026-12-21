// Rules of the website's src/page-rules.ts that the text of a site/ page can break, checked here before the
// website's import refuses the folder (checklist J10). Each function is pure: the caller passes the text in.
// The two rules that need the built website (every address exists, every link to a part of a page has its
// target) stay with the import.

const PHONE = /tel:[^)"\s]*|\d{3}[.-]\d{3}[.-]\d{4}/g;
const EXPLAINS = /(?:button|link) (?:opens|takes|leads|sends)|opens (?:an email|in a new)/gi;
const CAPITAL_Q = /QBasic|Qbasic|QBASIC/g;
const CODE_BLOCK = /^```([^\n]*)\n[\s\S]*?^```/gm;
const COLORED = ['javascript', 'shell', 'markup', 'basic'];
const PARTS = [
  'oss-fit',
  'oss-facts',
  'oss-onward',
  'oss-plan',
  'oss-reports',
  'oss-systems',
  'oss-demo',
  'oss-choices',
];
// A Markdown link may not be an email link (the site check refuses it), so email links are HTML.
const EMAIL_LINK = /href="(mailto:[^"]*)"/g;

const found = (text, pattern) => [...text.matchAll(pattern)].map((match) => match[0]);
const subjectOf = (link) => new URL(link).searchParams.get('subject') ?? '';
const emailLinks = (text) => [...text.matchAll(EMAIL_LINK)].map((match) => match[1] ?? '');

/** Faults in the words a reader sees, in a Markdown or a YAML file. */
export const wordingFaults = (text) => [
  ...found(text, PHONE).map((phone) => `shows the phone number "${phone}"`),
  ...found(text, EXPLAINS).map((words) => `"${words}" explains what a button or a link does`),
  ...found(text, CAPITAL_Q).map((name) => `writes "${name}" with a capital Q`),
];

const languageFaults = (text) =>
  [...text.matchAll(CODE_BLOCK)]
    .map((match) => (match[1] ?? '').trim().split(/\s+/)[0] ?? '')
    .filter((language) => !COLORED.includes(language) && !PARTS.includes(language))
    .map(
      (language) =>
        `a code block is in "${language}"; the website colors ${COLORED.slice(0, -1).join(', ')} and ${COLORED.at(-1)}`,
    );

/** Faults in the structure of a Markdown file: headings, code blocks and links. */
export const markupFaults = (text) => {
  const outsideCode = text.replace(CODE_BLOCK, '');
  return [
    ...found(outsideCode, /^# .*$/gm).map((heading) => `has the main heading "${heading}"; use ## and smaller`),
    ...languageFaults(text),
    ...found(outsideCode, /<a\b[^>]*\btarget=/gi).map(
      () => 'a link sets target itself; the website marks links to other websites',
    ),
    ...emailLinks(outsideCode)
      .filter((link) => subjectOf(link) === '')
      .map((link) => `the email link "${link}" has no subject`),
  ];
};

/** One fault per email subject that more than one email link in the folder uses. */
export const emailSubjectFaults = (files) => {
  const subjects = [...files.values()]
    .flatMap((text) => emailLinks(text).map(subjectOf))
    .filter((subject) => subject !== '');
  return [...new Set(subjects.filter((subject, index) => subjects.indexOf(subject) !== index))].map(
    (subject) => `two or more email links have the subject "${subject}"`,
  );
};
