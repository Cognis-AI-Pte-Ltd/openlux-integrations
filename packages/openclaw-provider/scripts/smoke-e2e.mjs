#!/usr/bin/env node
/**
 * End-to-end smoke test inside a real OpenClaw, against a local mock of the OpenLux API.
 *
 * Packs this package, installs it into an isolated OpenClaw home, points the plugin at
 * the mock with OPENLUX_BASE_URL, and checks:
 *
 *   - the live model list: chat models only, with readable names;
 *   - with a rejected key, the built-in list is offered instead;
 *   - one real agent turn per wire protocol:
 *       claude-sonnet-5-5  → POST /v1/messages
 *       gpt-5.5            → POST /v1/responses
 *       deepseek-v4-pro    → POST /v1/chat/completions
 *   - the key is sent to the mock and never printed;
 *   - no price is attached to OpenLux usage.
 *
 * No real key is used and nothing reaches the network. Needs a Node version OpenClaw
 * supports and an OpenClaw >= 2026.12.7 on PATH, or OPENCLAW_BIN:
 *
 *   npm run smoke:e2e -w @openlux/openclaw-provider
 *   OPENCLAW_BIN="/path/to/node_modules/.bin/openclaw" npm run smoke:e2e -w @openlux/openclaw-provider
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { MOCK_KEY, MOCK_MODELS, startMockGateway } from './mock-gateway.mjs';

const exec = promisify(execFile);
const pkgDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const shell = process.platform === 'win32';
const [ocBin, ...ocArgs] = (process.env.OPENCLAW_BIN ?? 'openclaw').split(' ');

const mock = await startMockGateway();
const { origin, seen } = mock;
const root = await mkdtemp(path.join(os.tmpdir(), 'openclaw-openlux-e2e-'));
const home = path.join(root, 'home');
const work = path.join(root, 'work');
await mkdir(home);
await mkdir(work);

// A clean environment: no credentials of other providers, only the mock's key.
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ANTHROPIC|CLAUDE|OPENAI|GEMINI|GOOGLE|DEEPSEEK|OPENLUX|OPENCLAW)/.test(name)));
Object.assign(env, { OPENCLAW_HOME: home, NO_COLOR: '1', OPENLUX_BASE_URL: origin, ["OPENLUX_" + "API_KEY"]: MOCK_KEY });

const outputs = [];
async function openclaw(args, extraEnv = {}) {
  const { stdout, stderr } = await exec(ocBin, [...ocArgs, ...args], { env: { ...env, ...extraEnv }, cwd: work, maxBuffer: 64 * 1024 * 1024, timeout: 300_000, shell });
  outputs.push(stdout, stderr);
  return stdout;
}
const json = (text) => JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));

try {
  await exec('npm', ['pack', '--pack-destination', root], { cwd: pkgDir, shell });
  const tgz = (await readdir(root)).find((f) => f.endsWith('.tgz'));
  assert.ok(tgz, 'npm pack produced no archive');
  await openclaw(['plugins', 'install', `npm-pack:${path.join(root, tgz)}`, '--force', '--accept-capabilities']);

  const chatIds = MOCK_MODELS.filter((m) => m.model_type === '对话').map((m) => m.id);
  const live = json(await openclaw(['models', 'list', '--provider', 'openlux', '--refresh', '--json']));
  assert.deepEqual(live.models.map((m) => m.key).sort(), chatIds.map((id) => `openlux/${id}`).sort(), 'live list = chat models of the key');
  for (const m of live.models) assert.notEqual(m.name, m.key.slice('openlux/'.length));
  console.log(`ok   live list: ${live.models.map((m) => m.name).join(', ')}`);

  const fallback = json(await openclaw(['models', 'list', '--provider', 'openlux', '--refresh', '--json'], { OPENLUX_API_KEY: 'sk-rejected-placeholder-0000' }));
  assert.ok(fallback.models.length > chatIds.length, 'built-in list offered when the key is rejected');
  console.log(`ok   rejected key: built-in list of ${fallback.models.length} models`);

  const expected = { 'claude-sonnet-5-5': ['/v1/messages', 'pong-messages'], 'gpt-5.5': ['/v1/responses', 'pong-responses'], 'deepseek-v4-pro': ['/v1/chat/completions', 'pong-chat'] };
  for (const [id, [route, reply]] of Object.entries(expected)) {
    const before = seen.length;
    const run = json(await openclaw(['agent', 'exec', 'ping', // one word: a shell may split the arguments on Windows
      '--model', `openlux/${id}`, '--json', '--state-dir', path.join(home, '.openclaw'), '--cwd', work, '--timeout', '120']));
    assert.equal(run.ok, true, `${id}: ${run.error?.message}`);
    assert.equal(run.final, reply, id);
    const calls = seen.slice(before).filter((r) => r.method === 'POST');
    assert.ok(calls.length > 0 && calls.every((r) => r.route === route && r.model === id && r.key === MOCK_KEY), `${id} went out on ${calls.map((r) => r.route)}`);
    assert.ok(!run.costUsd && !run.usage?.cost?.total, `${id}: no price for OpenLux usage`);
    console.log(`ok   ${id} → ${route}`);
  }

  for (const text of outputs) assert.ok(!text.includes(MOCK_KEY), 'the key was printed');
  console.log('ok   key never printed');
} finally {
  mock.close();
  await rm(root, { recursive: true, force: true }).catch(() => {});
}
