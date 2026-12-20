// Checks the description of a pull request, given in BODY. The description is text anyone can
// write, so it comes in the environment, never on a command line.
import { checkDescription } from './description.mjs';

try {
  const { scope, changeLog } = checkDescription(process.env['BODY'] ?? '', {
    dependencyUpdate: process.env['DEPENDENCY_UPDATE'] === 'true',
  });
  console.log(`change_scope: ${scope}`);
  console.log(`Change log: ${String(changeLog.length)} ${changeLog.length === 1 ? 'entry' : 'entries'}.`);
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(caught.message);
  process.exitCode = 1;
}
