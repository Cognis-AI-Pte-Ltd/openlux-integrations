import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_BASE_URL,
  DEFAULT_MODELS,
  KEY_PLACEHOLDER,
  OpenLuxConfigError,
  OpenLuxRequestError,
  anthropicBaseUrl,
  describeModel,
  fetchAvailableModels,
  maskKey,
  modelsFor,
  normalizeApiKey,
  normalizeBaseUrl,
  openAIBaseUrl,
  readApiKey,
  readBaseUrl,
  signupUrl,
} from '../src/index.ts';

describe('config', () => {
  it('normalizes keys', () => {
    assert.equal(normalizeApiKey('  sk-abc  '), 'sk-abc');
    assert.equal(normalizeApiKey('Bearer sk-abc'), 'sk-abc');
    assert.equal(normalizeApiKey('bearer   sk-abc'), 'sk-abc');
    assert.equal(normalizeApiKey('   '), undefined);
    assert.equal(normalizeApiKey(undefined), undefined);
  });

  it('reads the key and base URL from the environment', () => {
    assert.equal(readApiKey({ OPENLUX_API_KEY: 'sk-x' }), 'sk-x');
    assert.equal(readApiKey({}), undefined);
    assert.equal(readBaseUrl({}), DEFAULT_BASE_URL);
    assert.equal(readBaseUrl({ OPENLUX_BASE_URL: 'https://proxy.example.com/v1/' }), 'https://proxy.example.com');
  });

  it('accepts https and local http only', () => {
    assert.equal(normalizeBaseUrl('https://api.openlux.ai/'), 'https://api.openlux.ai');
    assert.equal(normalizeBaseUrl('https://api.openlux.ai/v1'), 'https://api.openlux.ai');
    assert.equal(normalizeBaseUrl('http://localhost:3000'), 'http://localhost:3000');
    for (const bad of ['http://api.openlux.ai', 'https://u:p@api.openlux.ai', 'https://api.openlux.ai/?a=1', 'not a url']) {
      assert.throws(() => normalizeBaseUrl(bad), OpenLuxConfigError, bad);
    }
  });

  it('masks keys', () => {
    assert.equal(maskKey('sk-placeholder-abcd'), 'sk-pl...abcd');
    assert.equal(maskKey('short'), '***');
  });

  it('builds SDK base URLs', () => {
    assert.equal(openAIBaseUrl(), 'https://api.openlux.ai/v1');
    assert.equal(anthropicBaseUrl(), 'https://api.openlux.ai');
    assert.match(KEY_PLACEHOLDER, /^sk-your-/);
  });
});

describe('models', () => {
  it('has a usable default list', () => {
    assert.ok(DEFAULT_MODELS.length >= 10);
    const ids = new Set<string>();
    for (const m of DEFAULT_MODELS) {
      assert.match(m.id, /^[\w.\-/:]+$/, m.id);
      assert.ok(!ids.has(m.id), `duplicate ${m.id}`);
      ids.add(m.id);
      assert.ok(m.formats.length > 0, m.id);
      assert.ok(m.input.includes('text'), m.id);
      assert.ok(m.contextWindow === null || m.contextWindow >= 1000, m.id);
    }
  });

  it('only keeps public fields', () => {
    const allowed = ['contextWindow', 'formats', 'id', 'input', 'reasoning', 'vendor'];
    for (const m of DEFAULT_MODELS) assert.deepEqual(Object.keys(m).sort(), allowed, m.id);
  });

  it('filters by format and describes unknown models', () => {
    assert.ok(modelsFor('anthropic').every((m) => m.formats.includes('anthropic')));
    assert.ok(modelsFor('anthropic').length > 0);
    assert.deepEqual(describeModel('some-new-model'), {
      id: 'some-new-model',
      vendor: null,
      formats: ['openai'],
      input: ['text'],
      reasoning: false,
      contextWindow: null,
    });
  });
});

describe('fetchAvailableModels', () => {
  const fakeFetch = (status: number, body: unknown, seen?: { url?: string; auth?: string }) =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      if (seen) {
        seen.url = String(url);
        seen.auth = new Headers(init?.headers).get('authorization') ?? undefined;
      }
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;

  it('lists models with formats from the response', async () => {
    const seen: { url?: string; auth?: string } = {};
    const known = DEFAULT_MODELS[0]!;
    const models = await fetchAvailableModels('sk-test', {
      fetch: fakeFetch(
        200,
        {
          data: [
            { id: known.id },
            { id: 'brand-new', supported_endpoint_types: ['anthropic', 'gemini'], model_type: '对话' },
            { id: 'brand-new' },
            { id: 'an-image-model', supported_endpoint_types: ['openai', 'image-generation'], model_type: '图像' },
            { id: 'gemini-only', supported_endpoint_types: ['gemini'] },
            { id: 'chat-en', model_type: 'chat' },
            { id: '' },
            {},
          ],
        },
        seen,
      ),
    });
    assert.equal(seen.url, 'https://api.openlux.ai/v1/models');
    assert.equal(seen.auth, 'Bearer sk-test');
    assert.deepEqual(
      models.map((m) => m.id),
      [known.id, 'brand-new', 'chat-en'],
    );
    assert.deepEqual(models[0], known);
    assert.deepEqual(models[1]!.formats, ['anthropic']);
  });

  it('reports a rejected key without leaking it', async () => {
    await assert.rejects(fetchAvailableModels('sk-secret-value', { fetch: fakeFetch(401, {}) }), (err: unknown) => {
      assert.ok(err instanceof OpenLuxRequestError);
      assert.equal(err.status, 401);
      assert.ok(!err.message.includes('sk-secret-value'));
      return true;
    });
  });

  it('rejects bad responses', async () => {
    await assert.rejects(fetchAvailableModels('k', { fetch: fakeFetch(500, {}) }), /HTTP 500/);
    await assert.rejects(fetchAvailableModels('k', { fetch: fakeFetch(200, { data: 'x' }) }), /no data/);
  });

  it('turns network errors into a request error', async () => {
    const failing = (async () => {
      throw new TypeError('fetch failed sk-secret-value');
    }) as typeof fetch;
    await assert.rejects(fetchAvailableModels('sk-secret-value', { fetch: failing }), (err: unknown) => {
      assert.ok(err instanceof OpenLuxRequestError);
      assert.ok(!err.message.includes('sk-secret-value'));
      return true;
    });
  });
});

describe('signupUrl', () => {
  it('tags the link with utm_source', () => {
    const url = new URL(signupUrl('openclaw'));
    assert.equal(url.origin, 'https://www.openlux.ai');
    assert.equal(url.searchParams.get('utm_source'), 'openclaw');
  });

  it('carries each integration\'s invite channel', () => {
    assert.equal(new URL(signupUrl('openclaw')).searchParams.get('channel'), 'c_fq4uysaz');
    assert.equal(new URL(signupUrl('deepseek-harness')).searchParams.get('channel'), 'c_ucdz5wxa');
  });
});
