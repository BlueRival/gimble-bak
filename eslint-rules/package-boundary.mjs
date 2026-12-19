// Reports a relative import that leaves the package of the importing file. A package uses another
// package only by its published name, so it never reaches into that package's source or build output.

import path from 'node:path';

function packageRootOf(filename) {
  const parts = filename.split(path.sep);
  const index = parts.lastIndexOf('packages');
  if (index === -1 || index + 1 >= parts.length - 1) return undefined;
  return parts.slice(0, index + 2).join(path.sep);
}

export const packageBoundary = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow relative imports that leave the package of the importing file.' },
    schema: [],
    messages: {
      outside: '`{{specifier}}` is outside this package. Import another package by its name.',
    },
  },
  create(context) {
    const root = packageRootOf(context.filename);
    if (!root) return {};
    const check = (source) => {
      if (source?.type !== 'Literal' || typeof source.value !== 'string') return;
      const specifier = source.value;
      if (!specifier.startsWith('.')) return;
      const target = path.resolve(path.dirname(context.filename), specifier);
      if (target.startsWith(root + path.sep)) return;
      context.report({ node: source, messageId: 'outside', data: { specifier } });
    };
    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
    };
  },
};
