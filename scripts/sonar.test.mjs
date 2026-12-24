// SonarQube Cloud's Automatic Analysis reads .sonarcloud.properties, which allows no wildcards
// (https://docs.sonarsource.com/sonarqube-cloud/advanced-setup/automatic-analysis), so every
// package's folders are named one by one. This test fails when a package is added and not listed.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.join(import.meta.dirname, '..');

const property = (text, key) =>
  text
    .split('\n')
    .find((line) => line.startsWith(`${key}=`))
    ?.slice(key.length + 1)
    .split(',') ?? [];

describe('.sonarcloud.properties', () => {
  const text = readFileSync(path.join(root, '.sonarcloud.properties'), 'utf8');
  // packages/gimble only passes on what @gimble/server exports, so it has no src folder to analyze.
  const packages = readdirSync(path.join(root, 'packages'))
    .filter((name) => existsSync(path.join(root, 'packages', name, 'src')))
    .sort();

  it('lists the src folder of every package as sources', () => {
    expect(property(text, 'sonar.sources')).toEqual(packages.map((name) => `packages/${name}/src`));
  });

  it('lists the test folder of every package as tests', () => {
    expect(property(text, 'sonar.tests')).toEqual(packages.map((name) => `packages/${name}/test`));
  });
});
