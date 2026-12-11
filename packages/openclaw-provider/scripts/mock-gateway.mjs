/**
 * A local stand-in for the OpenLux API, for tests that must not touch the real
 * service. It accepts one key and answers with OpenLux's response shapes:
 *
 *   GET  /v1/models              model list (with supported_endpoint_types, model_type)
 *   POST /v1/chat/completions    OpenAI Chat Completions SSE stream
 *   POST /v1/responses           OpenAI Responses SSE stream
 *   POST /v1/messages            Anthropic Messages SSE stream
 *
 * Run it directly to try the plugin by hand:
 *
 *   node scripts/mock-gateway.mjs        # prints the base URL and the key
 *
 * Same mock as packages/dsh-provider/scripts/mock-gateway.mjs.
 */
import http from 'node:http';
import { fileURLToPath } from 'node:url';

// Not a real key: only this mock accepts it.
export const MOCK_KEY = 'sk-smoke-test-key-not-real-0001';
// Also not a real key: the mock answers 401 to it, to test the fallback list.
export const REJECTED_KEY = 'sk-wrong-key-for-the-mock';

export const MOCK_MODELS = [
  { id: 'claude-sonnet-5-5', supported_endpoint_types: ['openai', 'anthropic'], model_type: '对话' },
  { id: 'gpt-5.5', supported_endpoint_types: ['openai', 'openai-response'], model_type: '对话' },
  { id: 'deepseek-v4-pro', supported_endpoint_types: ['openai'], model_type: '对话' },
  { id: 'gpt-image-2', supported_endpoint_types: ['image-generation'], model_type: '图像' },
];

const sse = (res, events) => {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  for (const event of events) res.write(event);
  res.end();
};
const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
const event = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;

/**
 * Start the mock on a free loopback port.
 * @returns the origin, every request seen so far, and a close function.
 */
export async function startMockGateway({ port = 0 } = {}) {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    const route = new URL(req.url, 'http://mock').pathname;
    const key = (req.headers.authorization ?? '').replace(/^Bearer /, '') || req.headers['x-api-key'];
    let body = '';
    for await (const chunk of req) body += chunk;
    let parsed;
    try { parsed = body ? JSON.parse(body) : undefined; } catch { parsed = undefined; }
    seen.push({ method: req.method, route, key, model: parsed?.model, body: parsed });
    if (key !== MOCK_KEY) return json(res, 401, { error: { message: 'Invalid token', type: 'new_api_error' } });

    if (req.method === 'GET' && route === '/v1/models') {
      return json(res, 200, { object: 'list', success: true, data: MOCK_MODELS.map((m) => ({ ...m, object: 'model', created: 1735689600, owned_by: 'openlux' })) });
    }
    if (req.method === 'POST' && route === '/v1/chat/completions') {
      const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id: 'chatcmpl-smoke', object: 'chat.completion.chunk', created: 1, model: parsed.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      return sse(res, [
        chunk({ role: 'assistant', content: '' }),
        chunk({ content: 'pong-chat' }),
        chunk({}, 'stop'),
        `data: ${JSON.stringify({ id: 'chatcmpl-smoke', object: 'chat.completion.chunk', created: 1, model: parsed.model, choices: [], usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 } })}\n\n`,
        'data: [DONE]\n\n',
      ]);
    }
    if (req.method === 'POST' && route === '/v1/responses') {
      const id = 'resp_smoke';
      const item = { type: 'message', id: 'msg_smoke', role: 'assistant', status: 'in_progress', content: [] };
      const part = { type: 'output_text', text: 'pong-responses', annotations: [] };
      const done = { ...item, status: 'completed', content: [part] };
      const base = { id, object: 'response', created_at: 1, model: parsed.model };
      return sse(res, [
        event('response.created', { sequence_number: 0, response: { ...base, status: 'in_progress', output: [] } }),
        event('response.output_item.added', { sequence_number: 1, output_index: 0, item }),
        event('response.content_part.added', { sequence_number: 2, item_id: item.id, output_index: 0, content_index: 0, part: { ...part, text: '' } }),
        event('response.output_text.delta', { sequence_number: 3, item_id: item.id, output_index: 0, content_index: 0, delta: 'pong-responses' }),
        event('response.output_text.done', { sequence_number: 4, item_id: item.id, output_index: 0, content_index: 0, text: 'pong-responses' }),
        event('response.content_part.done', { sequence_number: 5, item_id: item.id, output_index: 0, content_index: 0, part }),
        event('response.output_item.done', { sequence_number: 6, output_index: 0, item: done }),
        event('response.completed', {
          sequence_number: 7,
          response: { ...base, status: 'completed', output: [done], usage: { input_tokens: 5, output_tokens: 3, total_tokens: 8, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } },
        }),
      ]);
    }
    if (req.method === 'POST' && route === '/v1/messages') {
      return sse(res, [
        event('message_start', { message: { id: 'msg_smoke', type: 'message', role: 'assistant', model: parsed.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } } }),
        event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
        event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'pong-messages' } }),
        event('content_block_stop', { index: 0 }),
        event('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 3 } }),
        event('message_stop', {}),
      ]);
    }
    return json(res, 404, { error: { message: `no mock for ${req.method} ${route}` } });
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { origin: `http://127.0.0.1:${server.address().port}`, seen, close: () => server.close() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mock = await startMockGateway({ port: Number(process.env.PORT ?? 0) });
  console.log(`mock OpenLux API: baseURL ${mock.origin}   key ${MOCK_KEY}`);
}
