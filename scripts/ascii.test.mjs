import { describe, expect, it } from 'vitest';
import { nonAscii } from './ascii.mjs';

const cp = (code) => String.fromCodePoint(code);

describe('nonAscii', () => {
  it('finds nothing in plain text', () => {
    expect(nonAscii('const a = 1;\n// a comment\n')).toEqual([]);
  });

  it('gives the line and column of each character outside ASCII', () => {
    expect(nonAscii(`ok\na ${cp(0x2014)} b\nc${cp(0x201C)}d${cp(0x201D)}`)).toEqual([
      { line: 2, column: 3, character: 'U+2014' },
      { line: 3, column: 2, character: 'U+201C' },
      { line: 3, column: 4, character: 'U+201D' },
    ]);
  });

  it('counts a character outside the basic plane as one column', () => {
    expect(nonAscii(`\u{1F600}x${cp(0xE9)}`)).toEqual([
      { line: 1, column: 1, character: 'U+1F600' },
      { line: 1, column: 3, character: 'U+00E9' },
    ]);
  });

  it('accepts tabs and carriage returns', () => {
    expect(nonAscii('a\tb\r\nc')).toEqual([]);
  });
});
