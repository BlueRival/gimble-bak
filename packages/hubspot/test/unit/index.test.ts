import { UsageError } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { hubspot } from '../../src/index.js';

describe('hubspot.configure', () => {
  it('refuses options that are not valid and names each problem', () => {
    const configure = () => hubspot.configure({ clientId: 7 });
    expect(configure).toThrow(UsageError);
    expect(configure).toThrow(/^The connector options are not valid\. clientId: /);
  });

  it('uses the pinned API version whether or not the options name it', () => {
    expect(hubspot.configure({}).defaultVersion).toBe('2026-09');
    expect(hubspot.configure({ defaultVersion: '2026-09' }).defaultVersion).toBe('2026-09');
  });
});
