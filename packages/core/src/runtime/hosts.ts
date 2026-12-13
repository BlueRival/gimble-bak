function matches(host: string, allowed: string): boolean {
  return allowed.startsWith('*.') ? host.endsWith(allowed.slice(1)) : host === allowed;
}

/** Returns the parsed address when credentials may be sent to it, and undefined when not. */
export function allowedUrl(address: string, allowedHosts: readonly string[]): URL | undefined {
  const url = URL.canParse(address) ? new URL(address) : undefined;
  if (url === undefined || url.protocol !== 'https:') return undefined;
  if (url.username !== '' || url.password !== '' || url.port !== '') return undefined;
  return allowedHosts.some((allowed) => matches(url.hostname, allowed)) ? url : undefined;
}
