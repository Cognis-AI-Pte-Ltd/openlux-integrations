import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_MODELS, describeModel, type OpenLuxModel } from '@openlux-integrations/shared';
import { buildProvider, humanName, pickApi, toModelRow, VENDOR_PROFILES, type VendorProfile } from '../src/models.ts';
import { resolveOrigin } from '../src/settings.ts';

const ORIGIN = 'https://api.openlux.ai';
const model = (over: Partial<OpenLuxModel> & { id: string }): OpenLuxModel => ({ ...describeModel(over.id), ...over });

describe('humanName', () => {
  it('reads model ids the way vendors write them', () => {
    assert.equal(humanName('claude-sonnet-5-5'), 'Claude Sonnet 5.5');
    assert.equal(humanName('claude-opus-4-8'), 'Claude Opus 4.8');
    assert.equal(humanName('claude-fable-5-2'), 'Claude Fable 5.2');
    assert.equal(humanName('claude-opus-5'), 'Claude Opus 5');
    assert.equal(humanName('gpt-6.2-astra'), 'GPT-6.2 Astra');
    assert.equal(humanName('gpt-5.5'), 'GPT-5.5');
    assert.equal(humanName('deepseek-v4.1-flash'), 'DeepSeek V4.1 Flash');
    assert.equal(humanName('gemini-3.1-pro-preview'), 'Gemini 3.1 Pro Preview');
    assert.equal(humanName('moonshotai/kimi-k3'), 'Kimi K3');
  });

  it('never returns the id itself', () => {
    for (const id of ['x', 'Model', '1', '']) assert.notEqual(humanName(id), id);
  });
});

describe('pickApi', () => {
  it('sends Claude on Anthropic Messages and the rest on Chat Completions', () => {
    assert.equal(pickApi('claude-sonnet-5-5', ['openai', 'anthropic']), 'anthropic-messages');
    assert.equal(pickApi('gpt-5.5', ['openai', 'openai-response']), 'openai-completions');
    assert.equal(pickApi('claude-x', ['openai']), 'openai-completions');
  });

  it("follows the vendor's API only when OpenLux serves it", () => {
    assert.equal(pickApi('gpt-5.5', ['openai', 'openai-response'], 'openai-responses'), 'openai-responses');
    assert.equal(pickApi('gpt-5.5', ['openai'], 'openai-responses'), 'openai-completions');
    assert.equal(pickApi('gemini-x', ['openai'], 'google-generative-ai'), 'openai-completions');
  });

  it('returns undefined when no usable API is served', () => {
    assert.equal(pickApi('x', []), undefined);
  });
});

describe('toModelRow', () => {
  const claudeVendor: VendorProfile = {
    api: 'anthropic-messages',
    name: 'Claude Test 1',
    reasoning: true,
    input: ['text', 'image'],
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    thinkingLevelMap: { xhigh: 'xhigh', max: 'max' },
    compat: { codeMode: 'preferred' },
  };

  it('uses the vendor row when the API matches, at the bare origin', () => {
    const row = toModelRow(ORIGIN, model({ id: 'claude-test-1', formats: ['openai', 'anthropic'] }), claudeVendor)!;
    assert.equal(row.api, 'anthropic-messages');
    assert.equal(row.baseUrl, 'https://api.openlux.ai');
    assert.equal(row.name, 'Claude Test 1');
    assert.equal(row.reasoning, true);
    assert.deepEqual(row.thinkingLevelMap, claudeVendor.thinkingLevelMap);
    assert.deepEqual(row.compat, { codeMode: 'preferred' });
    assert.deepEqual(row.input, ['text', 'image']);
    assert.equal(row.maxTokens, 128_000);
  });

  it('drops thinking levels and switches when sent on another API', () => {
    const row = toModelRow(ORIGIN, model({ id: 'claude-test-1', formats: ['openai'] }), claudeVendor)!;
    assert.equal(row.api, undefined, 'inherits the provider default');
    assert.equal(row.baseUrl, undefined, 'inherits the provider /v1 base');
    assert.equal(row.reasoning, false);
    assert.equal(row.thinkingLevelMap, undefined);
    assert.equal(row.compat, undefined);
    assert.equal(row.contextWindow, 1_000_000, 'size facts still apply');
  });

  it('offers unknown models plain, with a readable name and no price', () => {
    const row = toModelRow(ORIGIN, model({ id: 'brand-new-2-1' }), undefined)!;
    assert.equal(row.name, 'Brand New 2.1');
    assert.equal(row.api, undefined);
    assert.equal(row.reasoning, false);
    assert.deepEqual(row.input, ['text']);
    assert.equal(row.contextWindow, 128_000);
    assert.equal(row.maxTokens, 32_768);
    assert.deepEqual(row.cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  });

  it('prefers the OpenLux context window and keeps the output cap inside it', () => {
    const row = toModelRow(ORIGIN, model({ id: 'gpt-x', formats: ['openai'], contextWindow: 64_000 }), { maxTokens: 128_000 })!;
    assert.equal(row.contextWindow, 64_000);
    assert.equal(row.maxTokens, 64_000);
  });

  it('skips models with no usable API', () => {
    assert.equal(toModelRow(ORIGIN, model({ id: 'x', formats: [] }), undefined), undefined);
  });

  it('serves GPT on Responses where both the vendor and OpenLux use it', () => {
    const row = toModelRow(ORIGIN, model({ id: 'gpt-5.5', formats: ['openai', 'openai-response'] }))!;
    assert.equal(row.api, 'openai-responses');
    assert.equal(row.baseUrl, undefined);
  });
});

describe('buildProvider', () => {
  it('builds every default model with a human name, no price and an absolute base URL', () => {
    const provider = buildProvider(ORIGIN);
    assert.equal(provider.baseUrl, 'https://api.openlux.ai/v1');
    assert.equal(provider.api, 'openai-completions');
    assert.equal(provider.models.length, DEFAULT_MODELS.length);
    for (const row of provider.models) {
      assert.notEqual(row.name, row.id, row.id);
      assert.doesNotMatch(row.name, /\bvia\b/i, row.id);
      assert.deepEqual(row.cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
      assert.ok(row.maxTokens <= row.contextWindow, row.id);
      if (row.baseUrl) assert.equal(row.api, 'anthropic-messages', row.id);
    }
  });

  it('points Claude rows at the configured origin', () => {
    const provider = buildProvider('https://proxy.example.com');
    assert.equal(provider.baseUrl, 'https://proxy.example.com/v1');
    const claude = provider.models.find((r) => r.id === 'claude-sonnet-5-5')!;
    assert.equal(claude.api, 'anthropic-messages');
    assert.equal(claude.baseUrl, 'https://proxy.example.com');
  });

  it('keeps live models the defaults do not know', () => {
    const provider = buildProvider(ORIGIN, [model({ id: 'claude-sonnet-5-5', formats: ['openai', 'anthropic'] }), model({ id: 'new-model' })]);
    assert.deepEqual(provider.models.map((r) => r.id), ['claude-sonnet-5-5', 'new-model']);
  });
});

describe('vendor profiles', () => {
  it('carries the bundled thinking levels for the same ids', () => {
    const sonnet = VENDOR_PROFILES.get('claude-sonnet-5-5');
    assert.equal(sonnet?.api, 'anthropic-messages');
    assert.ok(sonnet?.thinkingLevelMap);
    assert.equal(VENDOR_PROFILES.get('deepseek-v4-pro')?.api, 'openai-completions');
  });

  it('has no prices and no vendor notes in names', () => {
    for (const [id, profile] of VENDOR_PROFILES) {
      assert.equal((profile as Record<string, unknown>)['cost'], undefined, id);
      assert.doesNotMatch(profile.name ?? '', /\(/, id);
    }
  });
});

describe('resolveOrigin', () => {
  it('prefers the OpenClaw config, then OPENLUX_BASE_URL, then the default', () => {
    assert.equal(resolveOrigin({}, undefined), ORIGIN);
    assert.equal(resolveOrigin({ OPENLUX_BASE_URL: 'https://env.example.com/v1/' }, undefined), 'https://env.example.com');
    assert.equal(
      resolveOrigin({ OPENLUX_BASE_URL: 'https://env.example.com' }, { models: { providers: { openlux: { baseUrl: 'https://cfg.example.com/v1' } } } }),
      'https://cfg.example.com',
    );
  });

  it('refuses plain http outside localhost', () => {
    assert.throws(() => resolveOrigin({ OPENLUX_BASE_URL: 'http://api.openlux.ai' }, undefined));
    assert.equal(resolveOrigin({ OPENLUX_BASE_URL: 'http://127.0.0.1:8080' }, undefined), 'http://127.0.0.1:8080');
  });
});
