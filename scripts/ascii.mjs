/**
 * Lists the characters outside printable ASCII in a text, with where they are. Tab, line feed and carriage return
 * are allowed.
 */
export function nonAscii(text) {
  const found = [];
  let line = 1;
  let column = 0;
  for (const character of text) {
    column += 1;
    if (character === '\n') {
      line += 1;
      column = 0;
      continue;
    }
    const code = character.codePointAt(0);
    if (code === 9 || code === 13 || (code >= 32 && code <= 126)) continue;
    const hex = code.toString(16).toUpperCase().padStart(4, '0');
    found.push({ line, column, character: `U+${hex}` });
  }
  return found;
}

/**
 * The files to check, from the NUL-separated list `git ls-files -z` prints. The lock file is generated and left out.
 * Git lists an untracked nested repository, such as a worktree inside the checkout, as one entry ending in "/": it
 * is not part of this repository and is left out too.
 */
export function filesToCheck(listed) {
  return listed.split('\0').filter((file) => file !== '' && file !== 'package-lock.json' && !file.endsWith('/'));
}
