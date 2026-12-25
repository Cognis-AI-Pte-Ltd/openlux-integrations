import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { API_KEY_ENV, DEFAULT_BASE_URL, KEY_PLACEHOLDER, signupUrl } from '@openlux-integrations/shared';
import { buildProvider, DEFAULT_MODEL_ID, PACKAGE_NAME, PROVIDER_ID, PROVIDER_LABEL } from '../src/models.ts';

const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const pkg = JSON.parse(read('package.json'));
const manifest = JSON.parse(read('openclaw.plugin.json'));

// What `openclaw plugins install` and ClawHub read.
describe('package manifest', () => {
  it('declares the extension entry and install metadata', () => {
    assert.equal(pkg.name, PACKAGE_NAME);
    assert.deepEqual(pkg.openclaw.extensions, ['./dist/index.js']);
    assert.equal(pkg.openclaw.install.npmSpec, PACKAGE_NAME);
    assert.ok(pkg.openclaw.compat.pluginApi, 'ClawHub requires compat.pluginApi');
    assert.ok(pkg.openclaw.build.openclawVersion, 'ClawHub requires build.openclawVersion');
    for (const file of ['dist/index.js', 'openclaw.plugin.json', 'README.md', 'README.zh.md', 'LICENSE']) assert.ok(pkg.files.includes(file), file);
    assert.equal(pkg.repository.directory, 'packages/openclaw-provider');
  });

  it('keeps OpenClaw a peer, never a bundled dependency', () => {
    assert.equal(pkg.dependencies, undefined);
    assert.deepEqual(Object.keys(pkg.peerDependencies), ['openclaw']);
    assert.match(pkg.peerDependencies.openclaw, /^>=2026\.12\.7/);
  });
});

describe('openclaw.plugin.json', () => {
  it('names the provider and its key', () => {
    assert.equal(manifest.id, PROVIDER_ID);
    assert.deepEqual(manifest.providers, [PROVIDER_ID]);
    assert.equal(manifest.providerNames[PROVIDER_ID], PROVIDER_LABEL);
    assert.deepEqual(manifest.setup.providers, [{ id: PROVIDER_ID, envVars: [API_KEY_ENV] }]);
    const [choice] = manifest.providerAuthChoices;
    assert.equal(choice.provider, PROVIDER_ID);
    assert.equal(choice.method, 'api-key');
    assert.equal(choice.choiceLabel, 'OpenLux API key');
    assert.equal(choice.cliFlag, '--openlux-api-key');
    assert.equal(choice.optionKey, 'openluxApiKey');
  });

  it('lists the same rows the plugin builds, refreshed at run time', () => {
    const catalog = manifest.modelCatalog.providers[PROVIDER_ID];
    const built = buildProvider(DEFAULT_BASE_URL);
    assert.equal(catalog.baseUrl, built.baseUrl);
    assert.equal(catalog.api, built.api);
    assert.equal(catalog.defaultModel, DEFAULT_MODEL_ID);
    assert.deepEqual(catalog.models, built.models, 'run `npm run sync-manifest -w @openlux/openclaw-provider`');
    assert.equal(manifest.modelCatalog.discovery[PROVIDER_ID], 'refreshable');
  });

  it('keeps published vendor prices off OpenLux usage', () => {
    // Without this OpenClaw prices claude-* and gpt-* usage at the vendor's list price.
    assert.equal(manifest.modelPricing.providers[PROVIDER_ID].external, false);
  });
});

describe('READMEs', () => {
  for (const name of ['README.md', 'README.zh.md']) {
    it(`${name} links sign-up, uses the placeholder key and the current version`, () => {
      const text = read(name);
      assert.ok(text.includes(signupUrl('openclaw')), 'sign-up link');
      assert.ok(text.includes(KEY_PLACEHOLDER));
      assert.doesNotMatch(text.replaceAll(KEY_PLACEHOLDER, ''), /sk-[A-Za-z0-9]{6}/, 'no other key-like strings');
      for (const [, version] of text.matchAll(/@openlux\/openclaw-provider@(\d+\.\d+\.\d+[\w.-]*)/g)) assert.equal(version, pkg.version);
    });
  }
});
