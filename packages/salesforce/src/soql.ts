// Text values written into SOQL, written from these pages under
// https://developer.salesforce.com/docs/atlas.en-us.soql_sosl.meta/soql_sosl/
// sforce_api_calls_soql_select_quotedstringescapes.htm
// (the escape character is the backslash: \' \" \\ and \uXXXX; in a LIKE expression only, \_ and \% match the
// characters themselves)
// sforce_api_calls_soql_select_comparisonoperators.htm
// (LIKE: % matches zero or more characters, _ exactly one; comparisons on strings ignore case for all but unique
// case-sensitive fields)

const unicode = (character: string) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`;

/** The text with its quotes and backslashes escaped and its control characters as unicode escapes. */
const escaped = (text: string) => text.replace(/["'\\]/g, '\\$&').replace(/[\u0000-\u001f]/g, unicode);

/** The text as a SOQL string literal, for an equality. */
export const soqlText = (text: string) => `'${escaped(text)}'`;

/** A LIKE pattern that matches the text anywhere, with its wildcards matched as themselves. */
export const soqlContaining = (text: string) => `'%${escaped(text).replace(/[%_]/g, '\\$&')}%'`;
