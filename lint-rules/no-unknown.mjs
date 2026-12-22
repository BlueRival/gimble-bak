// Reports the `unknown` type. It is allowed where a value was caught: in a catch clause, and in the arrow function
// given to `.catch(...)`. The files that turn vendor bytes into typed values are left out in the lint config.

const isCatchCallback = (node) =>
  node.type === 'ArrowFunctionExpression' &&
  node.parent.type === 'CallExpression' &&
  node.parent.callee.type === 'MemberExpression' &&
  node.parent.callee.property.name === 'catch';

function isOfCaughtValue(node) {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === 'CatchClause' || isCatchCallback(current)) return true;
  }
  return false;
}

export const noUnknown = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow the unknown type outside the places that parse or catch a value.' },
    schema: [],
    messages: {
      unknown: 'unknown is allowed only where vendor bytes are parsed and in catch variables. Parse with a schema.',
    },
  },
  create: (context) => ({
    TSUnknownKeyword(node) {
      if (!isOfCaughtValue(node)) context.report({ node, messageId: 'unknown' });
    },
  }),
};
