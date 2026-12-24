// Loads gimble from a plain JavaScript CommonJS module, the way an application that uses `require` does.

const assert = require('node:assert/strict');
const { Decimal, connect } = require('@gimble/server');
const { decodeCursor, encodeCursor } = require('@gimble/server/connector');

assert.equal(typeof connect, 'function');
assert.equal(Decimal.parse('12.50'), '12.50');
assert.equal(Decimal.safeParse('1e3').success, false);
assert.equal(typeof decodeCursor(encodeCursor({ page: 2 }), Decimal).ok, 'boolean');
console.log('cjs: ok');
