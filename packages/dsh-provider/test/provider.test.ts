import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { describeModel, type OpenLuxModel } from '@openlux-integrations/shared';
import { Catalog } from '../src/catalog.ts';
import { pickApi, resolveModel, type VendorProfile } from '../src/profiles.ts';
import { KEY_REF, ROUTE } from '../src/route.ts';
import { desktopServesOpenLux, redact, resolveSettings } from '../src/settings.ts';
import { collectProfiles } from '../src/vendor-profiles.ts';

const ORIGIN = 'https://api.openlux.ai';
const model = (over: Partial<OpenLuxModel> & { id: string }): OpenLuxModel => ({ ...describeModel(over.id), ...over });

describe('pickApi', () => {
  it('sends Claude on Anthropic Messages and the rest on Chat Completions', () => {
    assert.equal(pickApi('claude-sonnet-5-5', ['openai', 'anthropic']), 'anthropic-messages');
    assert.equal(pickApi('gpt-5.5', ['openai', 'openai-response']), 'openai-completions');
    assert.equal(pickApi('claude-x', ['openai']), 'openai-completions');
  });

  it('follows the preferred API only when OpenLux serves it', () => {
    assert.equal(pickApi('gpt-5.5', ['openai', 'openai-response'], 'openai-responses'), 'openai-responses');
    assert.equal(pickApi('gpt-5.5', ['openai'], 'openai-responses'), 'openai-completions');
    assert.equal(pickApi('gemini-x', ['openai'], 'google-generative-ai'), 'openai-completions');
  });

  it('returns undefined when no usable API is served', () => {
    assert.equal(pickApi('x', []), undefined);
  });
});

describe('resolveModel', () => {
  const claudeVendor: VendorProfile = {
    api: 'anthropic-messages',
    reasoning: true,
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    thinkingLevelMap: { off: null, xhigh: 'xhigh', max: 'max' },
    compat: { forceAdaptiveThinking: true, supportsStrictTools: true, allowedFallbackModels: [{ provider: 'anthropic' }] },
  };

  it('uses the vendor profile when the API matches', () => {
    const r = resolveModel(ROUTE, ORIGIN, model({ id: 'claude-fable-5-2', formats: ['openai', 'anthropic'] }), claudeVendor, undefined)!;
    assert.equal(r.model.api, 'anthropic-messages');
    assert.equal(r.model.baseUrl, 'https://api.openlux.ai');
    assert.equal(r.model.provider, ROUTE);
    assert.equal(r.model.reasoning, true);
    assert.deepEqual(r.model.thinkingLevelMap, claudeVendor.thinkingLevelMap);
    // Vendor-platform switches are dropped.
    assert.deepEqual(r.model.compat, { forceAdaptiveThinking: true, supportsStrictTools: true });
    assert.deepEqual(r.model.input, ['text', 'image']);
    assert.deepEqual(r.model.cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  });

  it('drops thinking levels and switches when sent on another API', () => {
    const r = resolveModel(ROUTE, ORIGIN, model({ id: 'claude-fable-5-2', formats: ['openai'] }), claudeVendor, undefined)!;
    assert.equal(r.model.api, 'openai-completions');
    assert.equal(r.model.baseUrl, 'https://api.openlux.ai/v1');
    assert.equal(r.model.reasoning, false);
    assert.equal(r.model.thinkingLevelMap, undefined);
    assert.equal(r.model.compat, undefined);
    // Size facts still apply.
    assert.equal(r.model.contextWindow, 1_000_000);
  });

  it('offers unknown models plain', () => {
    const r = resolveModel(ROUTE, ORIGIN, model({ id: 'brand-new' }), undefined, undefined)!;
    assert.equal(r.model.api, 'openai-completions');
    assert.equal(r.model.reasoning, false);
    assert.deepEqual(r.model.input, ['text']);
    assert.equal(r.model.contextWindow, 128_000);
    assert.equal(r.model.maxTokens, 32_768);
  });

  it('prefers OpenLux context windows and applies user overrides', () => {
    const r = resolveModel(
      ROUTE,
      ORIGIN,
      model({ id: 'gpt-5.5', formats: ['openai', 'openai-response'], contextWindow: 400_000 }),
      { api: 'openai-responses', reasoning: true, contextWindow: 1_050_000, maxTokens: 128_000 },
      { id: 'gpt-5.5', name: 'GPT 5.5', maxTokens: 8000, reasoningLevels: ['off', 'high'] },
    )!;
    assert.equal(r.model.api, 'openai-responses');
    assert.equal(r.model.contextWindow, 400_000);
    assert.equal(r.model.name, 'GPT 5.5');
    assert.equal(r.model.maxTokens, 8000);
    assert.equal(r.pinnedMaxTokens, 8000);
    assert.equal(r.model.thinkingLevelMap?.high, 'high');
    assert.equal(r.model.thinkingLevelMap?.medium, null);
  });

  it('skips models with no usable API', () => {
    assert.equal(resolveModel(ROUTE, ORIGIN, model({ id: 'x', formats: [] }), undefined, undefined), undefined);
  });
});

describe('collectProfiles', () => {
  it('reads chat catalogs, record or array, first vendor wins', () => {
    const profiles = collectProfiles([
      {
        ANTHROPIC_MODELS: { 'claude-a': { id: 'claude-a', api: 'anthropic-messages', reasoning: true } },
        ANTHROPIC_IMAGE_MODELS: { 'img-a': { id: 'img-a' } },
      },
      { OTHER_MODELS: [{ id: 'claude-a', api: 'openai-completions' }, { id: 'm-b', contextWindow: 9000 }] },
    ]);
    assert.equal(profiles.get('claude-a')?.api, 'anthropic-messages');
    assert.equal(profiles.get('m-b')?.contextWindow, 9000);
    assert.equal(profiles.has('img-a'), false);
  });
});

describe('Catalog', () => {
  const listing = (ids: string[]) =>
    (async () =>
      new Response(JSON.stringify({ data: ids.map((id) => ({ id, model_type: '对话', supported_endpoint_types: ['openai'] })) }), {
        status: 200,
      })) as typeof fetch;
  const denied = (async () => new Response('{}', { status: 401 })) as typeof fetch;

  it('caches per key, keeps a disk copy and drops it on a rejected key', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'olx-catalog-'));
    try {
      const first = new Catalog({ cacheDir: dir, fetch: listing(['a', 'b']) });
      assert.deepEqual((await first.get(ORIGIN, 'sk-one')).models.map((m) => m.id), ['a', 'b']);
      const saved = fs.readFileSync(path.join(dir, 'models.json'), 'utf8');
      assert.ok(!saved.includes('sk-one'), 'the key must not be written to disk');

      // A restart serves the disk copy at once for the same key, not for another key.
      const second = new Catalog({ cacheDir: dir, fetch: denied });
      assert.deepEqual((await second.get(ORIGIN, 'sk-one')).models.map((m) => m.id), ['a', 'b']);
      await second.settled();
      await assert.rejects(second.get(ORIGIN, 'sk-one'), (err: { status?: number }) => err.status === 401);
      assert.equal(fs.existsSync(path.join(dir, 'models.json')), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports a changed list after a background refresh', async () => {
    let now = 0;
    let ids = ['a'];
    let changed = 0;
    const catalog = new Catalog({
      ttlMs: 1000,
      now: () => now,
      onChange: () => changed++,
      fetch: (async () => listing(ids)('')) as typeof fetch,
    });
    await catalog.get(ORIGIN, 'sk-x');
    ids = ['a', 'b'];
    now = 5000;
    assert.deepEqual((await catalog.get(ORIGIN, 'sk-x')).models.map((m) => m.id), ['a']);
    await catalog.settled();
    assert.equal(changed, 1);
    assert.deepEqual((await catalog.get(ORIGIN, 'sk-x')).models.map((m) => m.id), ['a', 'b']);
  });
});

describe('settings', () => {
  it('fills defaults and normalizes the address', () => {
    const s = resolveSettings({ sites: { [ROUTE]: { baseURL: 'https://proxy.example.com/v1/' } } });
    assert.equal(s.origin, 'https://proxy.example.com');
    assert.equal(s.apiKeyEnv, KEY_REF);
    assert.equal(s.displayName, 'OpenLux');
    assert.equal(resolveSettings(undefined).origin, ORIGIN);
    assert.throws(() => resolveSettings({ sites: { [ROUTE]: { baseURL: 'http://api.openlux.ai' } } }));
  });

  it('redacts keys', () => {
    assert.equal(redact('bad key sk-abcdefghijklmnop here'), 'bad key sk-<redacted> here');
    assert.equal(redact('x secret-value y', 'secret-value'), 'x <redacted> y');
  });

  it('detects the OpenLux desktop route', () => {
    const settings = (providers: unknown) => ({ describe: () => [{ ns: 'llm-pi-ai', value: { providers } }] });
    assert.equal(desktopServesOpenLux(settings({ openlux: { baseURL: 'https://api.openlux.ai/desktop/v1' } })), true);
    assert.equal(desktopServesOpenLux(settings({ openlux: { baseURL: 'https://api.openlux.ai/v1' } })), false);
    assert.equal(desktopServesOpenLux(undefined), false);
    assert.equal(desktopServesOpenLux({ describe: () => { throw new Error('not ready'); } }), false);
  });
});
