/** Replaces secrets and tenant ids in the JSON text of a recorded fixture. */

const special = /[.*+?^${}()|[\]\\]/g;

/** A number stays a number of the same length, so it still parses where it stood unquoted. */
function placeholder(secret: string, n: number): string {
  if (!/^\d+$/.test(secret)) return `secret-${String(n)}`;
  return `9${String(n).padStart(secret.length - 1, '0')}`;
}

/**
 * Gives a scrub that replaces each secret where it stands alone, not inside a longer word or number: the n-th secret
 * by `secret-<n>`, or by a number of the same length when it is all digits. The longest secrets go first.
 */
export function scrubOf(secrets: readonly string[]): (text: string) => string {
  const rules = secrets
    .map((secret, index) => ({ secret, to: placeholder(secret, index + 1) }))
    .filter(({ secret }) => secret !== '')
    .toSorted((a, b) => b.secret.length - a.secret.length)
    .map(({ secret, to }) => ({
      to,
      pattern: new RegExp(`(?<![A-Za-z0-9])${secret.replace(special, '\\$&')}(?![A-Za-z0-9])`, 'g'),
    }));
  return (text) => rules.reduce((scrubbed, { pattern, to }) => scrubbed.replace(pattern, to), text);
}

/**
 * Gives a scrub that replaces the name of the account in an address of its own. `allowedHosts` is the manifest's: a
 * suffix such as `*.example.com` stands for addresses that name an account, and an exact host is shared by all.
 */
export function scrubHosts(allowedHosts: readonly string[]): (text: string) => string {
  const shared = new Set(allowedHosts);
  const patterns = allowedHosts
    .filter((host) => host.startsWith('*.'))
    .map((host) => {
      const suffix = host.slice(1).replace(special, '\\$&');
      return new RegExp(`(?<![\\w.-])[a-z0-9-]+((?:\\.[a-z0-9-]+)*${suffix})(?!\\.?[\\w-])`, 'gi');
    });
  const named = (address: string, rest: string) => (shared.has(address.toLowerCase()) ? address : `example-co${rest}`);
  return (text) => patterns.reduce((scrubbed, pattern) => scrubbed.replace(pattern, named), text);
}

// Not the name of a property, which can hold an at sign too.
const email = /[\w.+-]+@((?:[\w-]+\.)+[\w-]+)(?![\w.-]*"\s*:)/g;
const madeUp = /(^|\.)example\.(com|net|org)$/;

/** Replaces every email address, except the made up ones the live suite writes. */
export function scrubEmails(text: string): string {
  return text.replace(email, (address, domain: string) => (madeUp.test(domain) ? address : 'person@example.com'));
}
