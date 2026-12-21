// Reports a string or template text that names a vendor. Text in a connector's or core's code can reach the client,
// and the client never learns which CRM is behind its connection. Names in comments and identifiers are allowed;
// the few files that speak to the operator (manifest, setup, option errors) are left out in the lint config.

export const noVendorName = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow vendor names in strings that may reach the client.' },
    schema: [
      {
        type: 'object',
        properties: { names: { type: 'array', items: { type: 'string' } } },
        required: ['names'],
        additionalProperties: false,
      },
    ],
    messages: {
      named: 'This text names {{name}}. Text that may reach the client never names a vendor; say "this CRM".',
    },
  },
  create(context) {
    const names = context.options[0]?.names ?? [];
    const check = (node, text) => {
      const name = names.find((candidate) => text.includes(candidate));
      if (name !== undefined) context.report({ node, messageId: 'named', data: { name } });
    };
    return {
      Literal: (node) => {
        if (typeof node.value === 'string') check(node, node.value);
      },
      TemplateElement: (node) => check(node, node.value.cooked ?? node.value.raw),
    };
  },
};
