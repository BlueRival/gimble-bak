import { describe, expect, it } from 'vitest';
import { missingSources } from './maps.mjs';

const packed = ['dist/esm/a.js', 'dist/esm/a.js.map', 'dist/cjs/sub/b.d.ts.map', 'src/a.ts', 'src/sub/b.ts'];

describe('missingSources', () => {
  it('finds nothing when every source a map names is in the package', () => {
    const maps = {
      'dist/esm/a.js.map': { sources: ['../../src/a.ts'] },
      'dist/cjs/sub/b.d.ts.map': { sources: ['../../../src/sub/b.ts'] },
    };
    expect(missingSources(packed, maps)).toEqual([]);
  });

  it('names each map source that is not in the package', () => {
    const maps = { 'dist/esm/a.js.map': { sources: ['../../src/a.ts', '../../src/gone.ts'] } };
    expect(missingSources(packed, maps)).toEqual([{ map: 'dist/esm/a.js.map', source: '../../src/gone.ts' }]);
  });

  it('resolves a source against the map sourceRoot', () => {
    const maps = { 'dist/esm/a.js.map': { sourceRoot: '../../src/', sources: ['a.ts'] } };
    expect(missingSources(packed, maps)).toEqual([]);
  });

  it('counts a source that climbs out of the package as missing', () => {
    const maps = { 'dist/esm/a.js.map': { sources: ['../../../outside/a.ts'] } };
    expect(missingSources(packed, maps)).toEqual([{ map: 'dist/esm/a.js.map', source: '../../../outside/a.ts' }]);
  });

  it('accepts a source whose content is inlined in the map', () => {
    const maps = { 'dist/esm/a.js.map': { sources: ['../../src/gone.ts'], sourcesContent: ['export {};'] } };
    expect(missingSources(packed, maps)).toEqual([]);
  });
});
