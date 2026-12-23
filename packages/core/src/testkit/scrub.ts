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
