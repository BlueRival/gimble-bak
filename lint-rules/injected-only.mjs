// Reports a direct read of the clock or of randomness: `Date.now()`, `new Date()` and `Math.random()`. The code gets
// both passed in, so that a test decides them. The one file that wraps them is left out in the lint config.

const isCallOf = (callee, object, property) =>
  callee.type === 'MemberExpression' && callee.object.name === object && callee.property.name === property;

export const injectedOnly = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow reading the clock or randomness directly.' },
    schema: [],
    messages: { clock: 'Use the injected clock.', random: 'Use the injected random source.' },
  },
  create: (context) => ({
    CallExpression(node) {
      if (isCallOf(node.callee, 'Date', 'now')) context.report({ node, messageId: 'clock' });
      if (isCallOf(node.callee, 'Math', 'random')) context.report({ node, messageId: 'random' });
    },
    NewExpression(node) {
      if (node.callee.name === 'Date' && node.arguments.length === 0) context.report({ node, messageId: 'clock' });
    },
  }),
};
