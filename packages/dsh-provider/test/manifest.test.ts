import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { signupUrl } from '@openlux-integrations/shared';
import { CONSOLE_URL, KEY_REF, PACKAGE_NAME, ROUTE } from '../src/route.ts';

const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const pkg = JSON.parse(read('package.json'));

// What awesome-dsh-plugin's submission gate and `dsh plugin add` read.
describe('package manifest', () => {
  it('declares an installable bundle under the expected name', () => {
    assert.equal(pkg.name, PACKAGE_NAME);
    assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
    assert.ok(pkg.files.includes('cordis.patch.yml'));
    assert.equal(pkg.exports['.'], './dist/index.js');
    assert.ok(pkg.files.includes('dist/index.js'));
    assert.equal(pkg.repository.directory, 'packages/dsh-provider');
  });

  it('keeps host packages as peers, never bundled dependencies', () => {
    assert.equal(pkg.dependencies, undefined);
    for (const name of Object.keys(pkg.peerDependencies)) assert.match(name, /^@(deepseek-ai|earendil-works)\//);
  });

  it('the patch row names this package and carries no key', () => {
    const patch = read('cordis.patch.yml');
    assert.match(patch, new RegExp(`name: '${PACKAGE_NAME}'`));
    assert.match(patch, /^\s+- id: openlux$/m);
    assert.doesNotMatch(patch, /sk-[A-Za-z0-9]{8}/);
  });

  it('the browser half uses the same route, key reference and link as the host half', () => {
    assert.equal(pkg.exports['./client'], './client.js');
    assert.ok(pkg.files.includes('client.js'));
    const client = read('client.js');
    assert.match(client, new RegExp(`id: '${PACKAGE_NAME}'`));
    assert.match(client, new RegExp(`ROUTE = '${ROUTE}'`));
    assert.match(client, new RegExp(`KEY_REF = '${KEY_REF}'`));
    assert.equal(CONSOLE_URL, signupUrl('deepseek-harness'));
    assert.ok(client.includes(`CONSOLE_URL = '${CONSOLE_URL}'`), 'client.js link differs from signupUrl()');
    for (const doc of ['docs/quickstart.en.md', 'docs/quickstart.zh.md']) assert.ok(read(doc).includes(CONSOLE_URL), doc);
  });

  it('ships an icon and short in-app notes in both languages', () => {
    assert.equal(pkg.icon, './icon.png');
    assert.ok(readFileSync(new URL('../icon.png', import.meta.url)).length > 1000);
    for (const lang of ['zh', 'en']) {
      const { meta } = JSON.parse(read(`locale/${lang}.json`));
      assert.ok(meta.title && meta.description, lang);
      assert.ok(read(meta.detail).length < 400, `${lang}: the in-app note must stay short`);
    }
  });

  it('README install commands use the current version', () => {
    for (const name of ['README.md', 'README.zh.md']) {
      for (const [, version] of read(name).matchAll(/@openlux\/dsh-provider@(\d+\.\d+\.\d+[\w.-]*)/g)) assert.equal(version, pkg.version, name);
    }
  });
});
