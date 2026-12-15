// Reports every function that can call itself on the same call stack, through calls inside the same
// file: a direct call, a call to `this.<name>` from a method of that name, or a cycle through other
// functions. Names are resolved by scope, so a parameter that shadows a function is a different callee.
//
// A call inside an unnamed callback counts for the named function around it, because a callback such
// as the one given to `forEach` runs during that call. Two kinds of unnamed function do not count:
// one given to a method that runs it later from the event loop (`then`, `addEventListener`, ...), and
// one that is returned or stored instead of passed to a call. Recursion across files is an import
// cycle and is not checked here.

const FUNCTION_TYPES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const RUNS_LATER = new Set([
  'then',
  'catch',
  'finally',
  'addEventListener',
  'setTimeout',
  'setInterval',
  'setImmediate',
  'queueMicrotask',
]);

function calledName(callee) {
  if (callee.type === 'Identifier') return callee.name;
  if (callee.type === 'MemberExpression' && !callee.computed) return callee.property.name;
  return undefined;
}

function findVariable(scope, name) {
  let current = scope;
  while (current) {
    const variable = current.set.get(name);
    if (variable) return variable;
    current = current.upper;
  }
  return undefined;
}

function bindingOf(fn, sourceCode) {
  if (fn.type === 'FunctionDeclaration' && fn.id) return sourceCode.getDeclaredVariables(fn)[0];
  const parent = fn.parent;
  if (parent.type === 'VariableDeclarator' && parent.id.type === 'Identifier') {
    return sourceCode.getDeclaredVariables(parent)[0];
  }
  const isMember = parent.type === 'MethodDefinition' || (parent.type === 'Property' && parent.value === fn);
  if (isMember && parent.key.type === 'Identifier') return `this:${parent.key.name}`;
  return undefined;
}

/** Whether calls inside this unnamed function happen during the call of the function around it. */
function runsInsideCaller(fn) {
  const parent = fn.parent;
  if (parent.type !== 'CallExpression' || !parent.arguments.includes(fn)) return false;
  return !RUNS_LATER.has(calledName(parent.callee));
}

function calleeOf(call, sourceCode) {
  const callee = call.callee;
  if (callee.type === 'Identifier') return findVariable(sourceCode.getScope(call), callee.name);
  const onThis = callee.type === 'MemberExpression' && callee.object.type === 'ThisExpression';
  if (onThis && !callee.computed && callee.property.type === 'Identifier') return `this:${callee.property.name}`;
  return undefined;
}

function callerOf(call, sourceCode) {
  let current = call.parent;
  while (current) {
    if (FUNCTION_TYPES.has(current.type)) {
      const binding = bindingOf(current, sourceCode);
      if (binding) return binding;
      if (!runsInsideCaller(current)) return undefined;
    }
    current = current.parent;
  }
  return undefined;
}

function reachesItself(start, calls) {
  const seen = new Set();
  const stack = [...(calls.get(start) ?? [])];
  while (stack.length > 0) {
    const next = stack.pop();
    if (next === start) return true;
    if (seen.has(next)) continue;
    seen.add(next);
    stack.push(...(calls.get(next) ?? []));
  }
  return false;
}

function nameOf(binding) {
  return typeof binding === 'string' ? binding.slice('this:'.length) : binding.name;
}

export const noRecursion = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow recursion, direct or through other functions in the same file.' },
    schema: [],
    messages: {
      recursion: 'Recursion is not allowed: `{{name}}` can call itself. Use a loop or an explicit stack.',
    },
  },
  create(context) {
    const sourceCode = context.sourceCode;
    const functions = [];
    const calls = new Map();
    return {
      ':function'(fn) {
        const binding = bindingOf(fn, sourceCode);
        if (binding) functions.push({ binding, node: fn });
      },
      CallExpression(call) {
        const caller = callerOf(call, sourceCode);
        const callee = calleeOf(call, sourceCode);
        if (!caller || !callee) return;
        calls.set(caller, [...(calls.get(caller) ?? []), callee]);
      },
      'Program:exit'() {
        for (const { binding, node } of functions) {
          if (!reachesItself(binding, calls)) continue;
          context.report({ node, messageId: 'recursion', data: { name: nameOf(binding) } });
        }
      },
    };
  },
};

