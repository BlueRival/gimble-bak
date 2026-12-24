/** Thrown when the application uses Gimble in a way it never can, such as with connector options that are wrong. */
export class UsageError extends Error {
  override readonly name = 'UsageError';
}
