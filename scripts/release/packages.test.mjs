import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { publishedPackages } from './packages.mjs';

const manifests = {
  server: { name: '@sample/server', version: '1.0.0' },
  crm: { name: '@sample/crm', version: '1.0.0' },
};
const files = {
  'package.json': { workspaces: ['packages/server', 'packages/*'] },
  'packages/server/package.json': manifests.server,
  'packages/crm/package.json': manifests.crm,
};
const source = {
  read: (file) => (file in files ? JSON.stringify(files[file]) : undefined),
  folders: () => ['server', 'crm'],
};

describe('publishedPackages', () => {
  it('gives a package once, at its first place, when a name and a pattern both match its folder', () => {
    assert.deepEqual(
      publishedPackages(source).map(({ folder }) => folder),
      ['packages/server', 'packages/crm'],
    );
  });
});
