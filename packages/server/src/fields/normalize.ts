// The forms in which search values and found values are compared, so that every connector matches the same way.

export function normalizeEmail(address: string): string {
  return address.trim().toLowerCase();
}

/** The digits of a phone number. Empty when the text has none. */
export function phoneDigits(number: string): string {
  return number.replace(/\D/g, '');
}

/** The domain in a domain name or web address, without `www.`. */
export function normalizeDomain(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#:].*$/s, '')
    .replace(/^www\./, '');
}

export function normalizeName(name: string): string {
  return name.trim();
}
