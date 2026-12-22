// Reports a line longer than `max` characters. Prettier wraps code at that width, but leaves a long comment or a long
// string as it is.

export const maxLineLength = {
  meta: {
    type: 'layout',
    docs: { description: 'Limit the length of a line, comments and strings included.' },
    schema: [
      { type: 'object', properties: { max: { type: 'number' } }, required: ['max'], additionalProperties: false },
    ],
    messages: { long: 'This line has {{length}} characters. The most is {{max}}.' },
  },
  create(context) {
    const { max } = context.options[0];
    return {
      Program() {
        for (const [index, { length }] of context.sourceCode.lines.entries()) {
          if (length <= max) continue;
          const loc = { start: { line: index + 1, column: 0 }, end: { line: index + 1, column: length } };
          context.report({ loc, messageId: 'long', data: { length: String(length), max: String(max) } });
        }
      },
    };
  },
};
