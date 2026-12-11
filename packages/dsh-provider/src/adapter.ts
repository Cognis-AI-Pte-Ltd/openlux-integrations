/**
 * LLM adapter for the OpenLux route.
 *
 * Wire protocols are served by the pi-ai SDK that DeepSeek Harness itself ships, and
 * the harness ↔ pi-ai conversion is delegated to the official `PiAiAdapter`, so
 * streaming, tool calls, reasoning replay, image budgets and error classification stay
 * identical to the built-in providers and follow DSH upgrades.
 *
 * Each operation captures its settings before its first await and works on one
 * immutable snapshot, so a settings change reaches the next request and never the one
 * in flight.
 *
 * The structure follows @model-go/dsh-modelgo-provider (MIT, Copyright (c) 2026 modelgo);
 * see THIRD_PARTY_NOTICES.md.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { LlmAdapter, LlmError } from '@deepseek-ai/dsh-llm';
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai';
import { createProvider } from '@earendil-works/pi-ai';
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy';
import type { PiModel, ResolvedModel } from './profiles.ts';

const MIB = 1024 * 1024;

/** Set while a call that named no reasoning level is on its way out. */
const providerDefault = new AsyncLocalStorage<boolean>();

/** Request fields the OpenAI-compatible format uses to switch thinking on or off. */
const THINKING_SWITCHES = ['thinking', 'enable_thinking'];

/**
 * Leave a model's own default alone when the user picked no reasoning level.
 *
 * For several vendors the SDK writes an explicit "thinking disabled" into a request
 * that names no level, which overrides the vendor's default and is refused by a model
 * that cannot turn thinking off. With no level chosen, the switch is taken out of the
 * request. A level the user did pick, including "off", is sent as chosen.
 */
function withProviderDefault(api: any): any {
  const wrap = (method: string) => (model: unknown, context: unknown, options: any) => {
    if (!providerDefault.getStore()) return api[method](model, context, options);
    return api[method](model, context, {
      ...options,
      onPayload: async (payload: unknown, nativeModel: unknown) => {
        const next = (await options?.onPayload?.(payload, nativeModel)) ?? payload;
        if (!next || typeof next !== 'object') return next;
        const out: Record<string, unknown> = { ...(next as Record<string, unknown>) };
        for (const field of THINKING_SWITCHES) delete out[field];
        return out;
      },
    });
  };
  return { ...api, stream: wrap('stream'), streamSimple: wrap('streamSimple') };
}

/** Drive a stream with the marker set on every step; an async generator resumes in its consumer's context. */
async function* asProviderDefault<T>(source: AsyncIterable<T>): AsyncGenerator<T> {
  const iterator = source[Symbol.asyncIterator]();
  try {
    for (;;) {
      const step = await providerDefault.run(true, () => iterator.next());
      if (step.done) return;
      yield step.value;
    }
  } finally {
    await iterator.return?.();
  }
}

const streamOf = <T>(source: AsyncIterable<T>, options: { reasoningEffort?: unknown }) =>
  options.reasoningEffort === undefined ? asProviderDefault(source) : source;

function piProviderFor(route: string, displayName: string, openAIBase: string, models: PiModel[]): unknown {
  return createProvider({
    id: route,
    name: displayName,
    baseUrl: openAIBase,
    auth: {
      apiKey: {
        name: displayName,
        resolve: ({ credential }: { credential?: { key?: string } }) =>
          Promise.resolve({ auth: credential?.key === undefined ? {} : { apiKey: credential.key }, source: displayName }),
      },
    },
    models,
    api: {
      'openai-completions': withProviderDefault(openAICompletionsApi()),
      'openai-responses': openAIResponsesApi(),
      'anthropic-messages': anthropicMessagesApi(),
    },
  });
}

/** One request snapshot: the route's settings, its key and its resolved models. */
export interface Capture {
  route: string;
  displayName: string;
  openAIBase: string;
  headers: Record<string, string>;
  apiKeyRef: unknown;
  requireApiKey(): Promise<string>;
  models(opts?: { signal?: AbortSignal }): Promise<{ items: ResolvedModel[]; stamp: number }>;
}

export interface AdapterHost {
  displayName(): string;
  capture(provider: string): Capture;
  reportError(error: unknown): void;
  logger: { warn(message: string): void } | undefined;
  retryPolicy(): unknown;
  streamIdleTimeoutMs(): number;
  resolveAttachments(): unknown;
  resolveImageAccess(attachments: unknown, ref: unknown): unknown;
}

const fingerprint = (secret: string) => createHash('sha256').update(secret).digest('hex').slice(0, 12);

export class OpenLuxAdapter extends LlmAdapter {
  private readonly host: AdapterHost;
  private readonly bound = new Map<string, { stamp: string; value: { inner: any; items: ResolvedModel[] } }>();

  constructor(host: AdapterHost) {
    super();
    this.host = host;
  }

  /** The request path downsizes images, so the host's accounting must see the same target. */
  imageRequestTarget(provider: string, model: string, image: unknown): unknown {
    const inner = this.bound.get(provider)?.value.inner;
    try {
      if (inner) return inner.imageRequestTarget(provider, model, image);
    } catch {
      // The model left the list.
    }
    return super.imageRequestTarget(provider, model, image);
  }

  providerInfo(provider: string) {
    return { id: provider, name: this.host.displayName() };
  }

  providerRetryPolicy() {
    return this.host.retryPolicy();
  }

  /** Rebuilt only when settings, key or model list change, so the inner adapter keeps its state across a turn. */
  private async bind(provider: string, signal?: AbortSignal) {
    const capture = this.host.capture(provider);
    const retryPolicy = this.host.retryPolicy();
    const streamIdleTimeoutMs = this.host.streamIdleTimeoutMs();
    const apiKey = await capture.requireApiKey();
    const resolved = await capture.models(signal ? { signal } : {});
    const stamp = JSON.stringify([capture.openAIBase, capture.displayName, capture.headers, fingerprint(apiKey), resolved.stamp, streamIdleTimeoutMs, retryPolicy]);
    const cached = this.bound.get(provider);
    if (cached?.stamp === stamp) return cached.value;
    const profile = {
      provider,
      displayName: capture.displayName,
      apiKeyEnv: capture.apiKeyRef,
      headers: capture.headers,
      streamIdleTimeoutMs,
      maxRequestImageBytes: 20 * MIB,
      maxRequestImages: 50,
      imageOffloadCountQuantum: 10,
      requestImagePixelBudget: 2048 * 2048,
      requestImageMaxBytes: MIB,
      retryPolicy,
      configuredMaxTokens: new Map(resolved.items.filter((r) => r.pinnedMaxTokens).map((r) => [r.model.id, r.pinnedMaxTokens])),
      modelErrors: new Map(),
      piProvider: piProviderFor(provider, capture.displayName, capture.openAIBase, resolved.items.map((r) => r.model)),
    };
    const profiles = new Map([[provider, profile]]);
    const inner = new PiAiAdapter({
      profiles: () => profiles,
      resolveApiKey: async () => apiKey,
      auth: undefined,
      resolveAttachments: this.host.resolveAttachments,
      resolveImageAccess: this.host.resolveImageAccess,
      onReplayDegrade: ({ model, reason }: { model: string; reason: string }) => this.host.logger?.warn(`openlux: replay degraded for ${model}: ${reason}`),
    });
    const value = { inner, items: resolved.items };
    this.bound.set(provider, { stamp, value });
    return value;
  }

  async listModels(provider: string) {
    let resolved;
    // No key yet, or the API is unreachable: offer nothing rather than fail the picker.
    try {
      resolved = await this.host.capture(provider).models();
    } catch (error) {
      this.host.reportError(error);
      return [];
    }
    return resolved.items.map(({ model }) => ({ provider, id: model.id, name: model.name, inputModalities: model.input }));
  }

  async resolveModel(provider: string, model: string, signal?: AbortSignal) {
    const { inner } = await this.bind(provider, signal);
    return inner.resolveModel(provider, model, signal);
  }

  async prepareCall(provider: string, model: string, signal?: AbortSignal) {
    const { inner } = await this.bind(provider, signal);
    const prepared = await inner.prepareCall(provider, model, signal);
    return { model: prepared.model, stream: (options: any) => streamOf(prepared.stream(options), options) };
  }

  async *stream(options: any) {
    const { inner, items } = await this.bind(options.provider, options.signal);
    if (!items.some((r) => r.model.id === options.model)) {
      throw new LlmError(`openlux: your key cannot call "${options.model}" on OpenLux, or the model is not a chat model`, 'UNKNOWN_MODEL');
    }
    yield* streamOf(inner.stream(options), options);
  }
}
