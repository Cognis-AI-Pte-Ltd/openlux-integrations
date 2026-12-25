/**
 * OpenLux provider for DeepSeek Harness.
 *
 * Registers the `openlux-api` provider route, shown as the OpenLux group in the model
 * picker. Models come from GET /v1/models, filtered to the chat models the key may use,
 * and each one is sent on the API OpenLux serves it on: Anthropic Messages for Claude,
 * Responses or Chat Completions for the rest.
 *
 * The key is a credential reference resolved per request through the DSH credential
 * service; this plugin never stores or logs a key value.
 *
 * The structure follows @model-go/dsh-modelgo-provider (MIT, Copyright (c) 2026 modelgo);
 * see THIRD_PARTY_NOTICES.md.
 */
import os from 'node:os';
import path from 'node:path';
import z from '@deepseek-ai/schemastery';
import { credentialRef } from '@deepseek-ai/dsh-credentials';
import {
  LlmError,
  RetryPolicySchema,
  assertUsableApiKey,
  attributionHeaders,
  resolveImageAttachmentAccess,
  resolveRetryPolicy,
} from '@deepseek-ai/dsh-llm';
import { OpenLuxConfigError, normalizeApiKey, normalizeBaseUrl, openAIBaseUrl } from '@openlux-integrations/shared';
import { OpenLuxAdapter, type Capture } from './adapter.ts';
import { Catalog, DEFAULT_TTL_MS } from './catalog.ts';
import { APIS, LEVELS, resolveModel } from './profiles.ts';
import { CONSOLE_URL, DEFAULT_ORIGIN, DISPLAY_NAME, KEY_ENV_FALLBACKS, KEY_REF, ROUTE } from './route.ts';
import { desktopServesOpenLux, redact, resolveSettings, type RouteSettings } from './settings.ts';
import { vendorProfiles } from './vendor-profiles.ts';

export const name = 'openlux';
export const inject = ['llm'];

const Model = z.object({
  id: z.string().required().description('Model id as OpenLux lists it.'),
  name: z.string().description('Display name in the model picker.'),
  contextWindow: z.number().step(1).min(1).description('Context window in tokens.'),
  maxTokens: z.number().step(1).min(1).description('Maximum output tokens, sent as the per-request cap.'),
  input: z.array(z.union(['text', 'image'])).default(undefined).description('Input types the model accepts.'),
  reasoningLevels: z.array(z.union([...LEVELS])).default(undefined).description('Reasoning levels to offer. Only list levels the model accepts.'),
  api: z.union([...APIS]).description('Force the wire protocol for this model.'),
});

const Route = z.object({
  displayName: z.string().default(DISPLAY_NAME).description('Group heading in the model picker.'),
  baseURL: z.string().default(DEFAULT_ORIGIN).description('API address, with or without /v1. Must be https.'),
  // Defaulted here so Settings → Models can show whether the key is set.
  apiKeyEnv: z.string().role('credential-ref').default(KEY_REF).description('Credential reference holding the OpenLux API key.'),
  headers: z.dict(z.string()).description('Extra HTTP headers sent to OpenLux.'),
  models: z.array(Model).default([]).description('Empty serves every chat model your key can call. A non-empty list serves exactly these.'),
});

export const Config = z.object({
  sites: z.object({ [ROUTE]: Route.description(`OpenLux — ${DEFAULT_ORIGIN}`) }).description('The OpenLux API.'),
  catalogTtlMs: z.number().min(10_000).default(DEFAULT_TTL_MS).description('How long a fetched model list is reused before OpenLux is asked again.'),
  streamIdleTimeoutMs: z.number().min(1000).max(2147483647).default(300_000).description('Abort a model stream that stays silent this long.'),
  retryPolicy: RetryPolicySchema,
}).volatile();

export function apply(ctx: any, config: any) {
  const settingsNs = ctx.fiber?.entry?.options?.id ?? name;
  const current = () => (typeof config?.get === 'function' ? config.get() : config) ?? {};

  // One log line per distinct failure, not one per picker refresh.
  let lastError: string | undefined;
  const reportError = (error: any) => {
    const line = `${error?.code ?? error?.status ?? 'ERROR'}: ${redact(error?.message ?? error)}`;
    if (lastError === line) return;
    lastError = line;
    ctx.logger.warn(`openlux: ${line}`);
  };

  let settingsMemo: { raw: unknown; value: RouteSettings } | undefined;
  const settings = (): RouteSettings => {
    const raw = current();
    if (settingsMemo && settingsMemo.raw === raw) return settingsMemo.value;
    const value = resolveSettings(raw);
    settingsMemo = { raw, value };
    return value;
  };
  const checkRoute = (provider: string) => {
    if (provider !== ROUTE) throw new LlmError(`openlux: this plugin does not serve the provider route "${provider}"`, 'UNKNOWN_PROVIDER');
  };

  const keyFor = async (route: RouteSettings): Promise<string> => {
    const ref = credentialRef(route.apiKeyEnv);
    const stored = (await ctx.get('credentials')?.resolve(ref))?.value;
    // Headless and bare compositions may mount no credential service; the environment still answers.
    const fromEnv = [route.apiKeyEnv, ...KEY_ENV_FALLBACKS].map((v) => process.env[v]).find(Boolean);
    const value = normalizeApiKey(stored ?? fromEnv);
    if (!value) {
      throw new LlmError(`openlux: no key set. Open Settings → Models, find OpenLux and paste a key (create one at ${CONSOLE_URL}).`, 'MISSING_CREDENTIAL');
    }
    return assertUsableApiKey(value, 'openlux', ref);
  };

  // The same home the launcher uses; plugin-owned data lives beside the profiles.
  const dshHome = process.env['DSH_HOME'] && path.isAbsolute(process.env['DSH_HOME']) ? process.env['DSH_HOME'] : path.join(os.homedir(), '.dsh');
  const catalog = new Catalog({
    cacheDir: path.join(dshHome, 'plugin-data', 'openlux-dsh-provider'),
    ttlMs: current().catalogTtlMs ?? DEFAULT_TTL_MS,
    headers: () => attributionHeaders(),
    onChange: () => {
      try {
        ctx.emit('llm/models-updated', ROUTE);
      } catch (error) {
        ctx.logger.warn(error);
      }
    },
    onError: reportError,
  });

  const listFor = async (route: RouteSettings, apiKey: string, opts: { signal?: AbortSignal; force?: boolean }) => {
    try {
      const listed = await catalog.get(route.origin, apiKey, opts);
      lastError = undefined;
      return listed;
    } catch (error: any) {
      if (opts.signal?.aborted) throw error;
      const auth = error?.status === 401 || error?.status === 403;
      throw new LlmError(redact(`openlux: cannot read the model list from ${route.origin}: ${error?.message ?? error}`, apiKey), auth ? 'AUTH' : 'TRANSPORT', { cause: error });
    }
  };

  /** The models this key can call, resolved to pi-ai models. */
  const modelsFor = async (route: RouteSettings, apiKey: string, { signal }: { signal?: AbortSignal } = {}) => {
    const explicit = route.models;
    let listed;
    try {
      listed = await listFor(route, apiKey, signal ? { signal } : {});
    } catch (error) {
      if (!explicit.length || signal?.aborted) throw error;
    }
    const vendors = await vendorProfiles();
    const byId = new Map((listed?.models ?? []).map((m) => [m.id, m]));
    const overrides = new Map(explicit.map((o) => [o.id, o]));
    const wanted = explicit.length
      ? explicit.map((o) => byId.get(o.id) ?? { id: o.id, vendor: null, formats: ['openai' as const], input: ['text' as const], reasoning: false, contextWindow: null })
      : [...byId.values()];
    const items = wanted
      .map((m) => resolveModel(ROUTE, route.origin, m, vendors.get(m.id), overrides.get(m.id)))
      .filter((r) => r !== undefined);
    return { items, stamp: listed?.fetchedAt ?? 0 };
  };

  // Capture settings and credential reference before any await.
  const capture = (provider: string): Capture => {
    checkRoute(provider);
    const route = structuredClone(settings());
    let key: Promise<string> | undefined;
    const requireApiKey = () => (key ??= keyFor(route));
    return {
      route: ROUTE,
      displayName: route.displayName,
      openAIBase: openAIBaseUrl(route.origin),
      headers: route.headers,
      apiKeyRef: credentialRef(route.apiKeyEnv),
      requireApiKey,
      models: async (opts) => modelsFor(route, await requireApiKey(), opts),
    };
  };

  const adapter = new OpenLuxAdapter({
    displayName: () => settings().displayName,
    capture,
    reportError,
    logger: ctx.logger,
    retryPolicy: () => resolveRetryPolicy(current().retryPolicy, 'openlux retryPolicy'),
    streamIdleTimeoutMs: () => current().streamIdleTimeoutMs ?? 300_000,
    resolveAttachments: () => ctx.get('attachments'),
    resolveImageAccess: (attachments: unknown, ref: unknown) =>
      resolveImageAttachmentAccess(attachments, (hostPath: string) => ctx.get('fs')?.processPathFromHostPath(hostPath), ref),
  });

  // ------------------------------------------------------------ provider route
  if (desktopServesOpenLux(ctx.get('settings'))) {
    ctx.logger.info('openlux: this profile already serves OpenLux through the desktop app; the plugin stays idle.');
    return;
  }

  let registration: any;
  let directory: any;
  let directoryKey: string | undefined;
  // Registering publishes `llm/adapters-updated` synchronously, which lands back here.
  let registering = false;
  const syncRegistration = () => {
    if (registering) return;
    registering = true;
    try {
      let route: RouteSettings;
      try {
        route = settings();
      } catch (error) {
        if (!(error instanceof OpenLuxConfigError)) throw error;
        ctx.logger.warn(`openlux: ${error.message}`);
        return;
      }
      const entries = [{
        provider: ROUTE,
        displayName: route.displayName,
        settingsNs,
        settingsPath: ['sites', ROUTE],
        declared: false,
        defaultBaseURL: route.origin,
      }];
      const key = JSON.stringify(entries);
      try {
        if (directoryKey !== key) {
          if (directory) directory.replace(entries);
          else directory = ctx.llm.registerConfigurableProviders(entries);
          directoryKey = key;
        }
      } catch (error: any) {
        ctx.logger.warn(`openlux: provider directory not updated: ${error?.message ?? error}`);
      }
      if (registration) return;
      try {
        registration = ctx.llm.registerAdapter([ROUTE], adapter);
      } catch (error: any) {
        // Another adapter holds the route; `llm/adapters-updated` retries once it is released.
        ctx.logger.warn(`openlux: the "${ROUTE}" route is held by another plugin (${error?.code ?? error?.message})`);
      }
    } finally {
      registering = false;
    }
  };
  syncRegistration();
  ctx.effect(() => () => {
    registration?.();
    registration = undefined;
    directory?.();
    directory = undefined;
    directoryKey = undefined;
  });
  ctx.on('llm/adapters-updated', () => {
    if (!registration) syncRegistration();
  });
  // A key saved or removed in Settings changes what the route offers: tell the picker.
  ctx.on('credentials/reference-updated', (ref: unknown) => {
    if (settings().apiKeyEnv !== String(ref)) return;
    lastError = undefined;
    try {
      ctx.emit('llm/models-updated', ROUTE);
    } catch (error) {
      ctx.logger.warn(error);
    }
  });
  ctx.on('loader/volatile-update', () => {
    settingsMemo = undefined;
    catalog.ttlMs = current().catalogTtlMs ?? DEFAULT_TTL_MS;
    catalog.invalidate();
    try {
      syncRegistration();
    } catch (error) {
      ctx.logger.error(error);
    }
  });

  // ------------------------------------------------------------ model discovery
  // Answers the settings surface's "fetch available models" and the key card's check.
  if (typeof ctx.llm.registerModelDiscovery === 'function') {
    ctx.effect(() =>
      ctx.llm.registerModelDiscovery(settingsNs, async (request: any, signal?: AbortSignal) => {
        if (request.provider !== undefined && request.provider !== ROUTE) {
          throw new LlmError('openlux: model discovery only answers for the OpenLux route', 'UNKNOWN_PROVIDER');
        }
        const route = { ...structuredClone(settings()), ...(request.baseURL ? { origin: normalizeBaseUrl(request.baseURL) } : {}) };
        const apiKey = request.apiKey ? assertUsableApiKey(normalizeApiKey(request.apiKey) ?? '', 'openlux', route.apiKeyEnv) : await keyFor(route);
        const listed = await listFor(route, apiKey, signal ? { signal, force: true } : { force: true });
        const vendors = await vendorProfiles();
        return listed.models
          .map((m) => resolveModel(ROUTE, route.origin, m, vendors.get(m.id), undefined)?.model)
          .filter((m) => m !== undefined)
          .map((m) => ({ id: m.id, name: m.name, contextWindow: m.contextWindow, maxTokens: m.maxTokens, inputModalities: m.input }));
      }),
    );
  }
}
