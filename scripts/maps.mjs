// Checks that the source maps in a package lead somewhere: each source a map names is a file in the same package.

import path from 'node:path';

/**
 * Each source that a map names but the package does not hold. `packed` lists the package's file paths; `maps` holds
 * each map's parsed JSON by its path. A source whose content is inlined in the map needs no file.
 */
export function missingSources(packed, maps) {
  const files = new Set(packed);
  const missing = [];
  for (const [map, { sourceRoot = '', sources, sourcesContent = [] }] of Object.entries(maps)) {
    sources.forEach((source, index) => {
      if (typeof sourcesContent[index] === 'string') return;
      const file = path.posix.normalize(path.posix.join(path.posix.dirname(map), sourceRoot, source));
      if (!files.has(file)) missing.push({ map, source });
    });
  }
  return missing;
}
