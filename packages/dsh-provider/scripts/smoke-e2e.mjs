#!/usr/bin/env node
/**
 * End-to-end smoke test on the real engine, against a local mock of the OpenLux API.
 *
 * Packs this package, installs it into an isolated headless profile, points the route
 * at the mock, and runs one real `dsh` task per wire protocol:
 *
 *   claude-sonnet-5-5  → POST /v1/messages
 *   gpt-5.5            → POST /v1/responses
 *   deepseek-v4-pro    → POST /v1/chat/completions
 *
 * This proves what unit tests cannot: the plugin loads inside the host, the route
 * registers, each request leaves on the expected protocol, and the key is sent and
 * never printed. No real key is used and nothing reaches the network.
 *
 *   npm run smoke:e2e -w @openlux/dsh-provider
 *   DSH_BIN="npx -y @deepseek-ai/dsh@0.2.2-rc.5" npm run smoke:e2e -w @openlux/dsh-provider
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { MOCK_KEY, startMockGateway } from './mock-gateway.mjs';

const exec = promisify(execFile);
const pkgDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const shell = process.platform === 'win32';
const [dshBin, ...dshArgs] = (process.env.DSH_BIN ?? 'dsh').split(' ');
const mock = await startMockGateway();
const { origin, seen } = mock;

const root = await mkdtemp(path.join(os.tmpdir(), 'dsh-openlux-e2e-'));
const work = path.join(root, 'work');
await mkdir(work);
const env = { ...process.env, DSH_HOME: path.join(root, 'dsh-home'), NO_COLOR: '1', OPENLUX_API_KEY: MOCK_KEY };
delete env.OPENLUX_DSH_API_KEY;
const dsh = (args) => exec(dshBin, [...dshArgs, ...args], { env, cwd: work, maxBuffer: 64 * 1024 * 1024, timeout: 180_000, shell });
const patchFile = path.join(env.DSH_HOME, 'profiles', 'headless', 'cordis.patch.yml');
const selectModel = (model) => writeFile(patchFile, [
  '- id: openlux',
  '  config:',
  '    sites:',
  `      openlux-api: { baseURL: '${origin}' }`,
  '- id: agent-default-model',
  `  config: { provider: openlux-api, model: ${model} }`,
  '',
].join('\n'));

try {
  const packed = await exec('npm', ['pack', '--pack-destination', root], { cwd: pkgDir, shell });
  const tarball = path.join(root, packed.stdout.trim().split('\n').at(-1).trim());
  await dsh(['plugin', '--profile', 'headless', 'add', '--workspace-root', tarball]);

  const cases = [
    { model: 'claude-sonnet-5-5', route: '/v1/messages', reply: 'pong-messages' },
    { model: 'gpt-5.5', route: '/v1/responses', reply: 'pong-responses' },
    { model: 'deepseek-v4-pro', route: '/v1/chat/completions', reply: 'pong-chat' },
  ];
  for (const c of cases) {
    seen.length = 0;
    await selectModel(c.model);
    const run = await dsh(['--profile', 'headless', '"Reply with the single word ping."']).catch((error) => error);
    const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
    assert.match(run.stdout ?? '', new RegExp(c.reply), `${c.model}: expected the mock reply.\n${output.slice(-3000)}`);
    const calls = seen.filter((s) => s.method === 'POST');
    assert.ok(calls.length > 0 && calls.every((s) => s.route === c.route && s.model === c.model),
      `${c.model}: unexpected model requests ${JSON.stringify(calls.map(({ body, ...rest }) => rest))}`);
    assert.ok(seen.every((s) => s.key === MOCK_KEY), `${c.model}: a request went out without the key`);
    assert.doesNotMatch(output, /sk-smoke-test-key/, `${c.model}: the key value leaked into the output`);
    console.log(`ok: openlux-api/${c.model} → ${c.route} (${seen.length} requests)`);
  }
} finally {
  mock.close();
  if (!process.env.KEEP_SMOKE_DIR) await rm(root, { recursive: true, force: true });
  else console.log(`kept ${root}`);
}
