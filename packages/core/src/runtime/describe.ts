/** Puts something that was thrown into words, for the operator only. */
export function describe(error: unknown): string {
  if (!(error instanceof Error)) return 'Something that is not an error was thrown.';
  return error.cause instanceof Error ? `${error.message}: ${error.cause.message}` : error.message;
}
