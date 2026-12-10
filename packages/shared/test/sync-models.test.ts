import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
// @ts-expect-error plain JS script without types
import { parseContext, pickModels } from '../../../scripts/sync-models.mjs';

describe('sync-models', () => {
  it('parses context tags', () => {
    assert.equal(parseContext(['对话', '1M']), 1_000_000);
    assert.equal(parseContext(['400K']), 400_000);
    assert.equal(parseContext(['对话']), null);
  });

  it('keeps only public fields of chat models, most used first', () => {
    const catalog = {
      vendors: [{ id: 1, name: 'Acme', description: 'internal note' }],
      retired_models: [{ model: 'old-model' }],
      data: [
        { model_name: 'b', tags: '对话,识图,1M', supported_endpoint_types: ['openai'], usage_count: 5, vendor_id: 1, enable_groups: ['Group-1'], description: 'x', model_ratio: 2 },
        { model_name: 'a', tags: '对话,思考', supported_endpoint_types: ['anthropic', 'openai', 'gemini'], usage_count: 9, vendor_id: 2 },
        { model_name: 'old-model', tags: '对话', supported_endpoint_types: ['openai'], usage_count: 99 },
        { model_name: 'img', tags: '绘画', supported_endpoint_types: ['openai'], usage_count: 50 },
        { model_name: 'gem', tags: '对话', supported_endpoint_types: ['gemini'], usage_count: 40 },
        { model_name: 'pin', tags: '对话', supported_endpoint_types: ['openai'], usage_count: 1 },
      ],
    };
    const out = pickModels(catalog, 2, ['pin']);
    assert.deepEqual(out, [
      { id: 'a', vendor: null, formats: ['openai', 'anthropic'], input: ['text'], reasoning: true, contextWindow: null },
      { id: 'b', vendor: 'Acme', formats: ['openai'], input: ['text', 'image'], reasoning: false, contextWindow: 1_000_000 },
      { id: 'pin', vendor: null, formats: ['openai'], input: ['text'], reasoning: false, contextWindow: null },
    ]);
  });
});
