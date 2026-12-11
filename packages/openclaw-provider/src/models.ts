/**
 * Turning OpenLux models into OpenClaw model rows. No OpenClaw imports: this module is
 * shared by the plugin runtime, the manifest sync script and the unit tests.
 *
 * Every fact comes from the first source that has it:
 *
 *   1. what OpenLux publishes: the API formats in /v1/models, and the image input and
 *      context window in the shared default list;
 *   2. the vendor's row with the same id in the model catalogs OpenClaw bundles
 *      (src/vendor-profiles.json, see scripts/sync-vendor-profiles.mjs). Thinking levels
 *      and wire switches are used only when the model is sent on the API that row
 *      describes;
 *   3. a conservative default: text only, no thinking levels, 128K context.
 *
 * Unknown models are offered plain on purpose: a thinking level the model did not
 * advertise, or an image it cannot read, would be refused upstream.
 */
import {
  anthropicBaseUrl,
  DEFAULT_MODELS,
  FALLBACK_CONTEXT_WINDOW,
  openAIBaseUrl,
  type ApiFormat,
  type OpenLuxModel,
} from '@openlux-integrations/shared';
import snapshot from './vendor-profiles.json' with { type: 'json' };

export const PROVIDER_ID = 'openlux';
export const PROVIDER_LABEL = 'OpenLux';
export const PACKAGE_NAME = '@openlux/openclaw-provider';

export const APIS = ['openai-completions', 'anthropic-messages', 'openai-responses'] as const;
export type ModelApi = (typeof APIS)[number];

/** API every model uses unless its row says otherwise. */
export const DEFAULT_API: ModelApi = 'openai-completions';

/** Output cap for models whose vendor publishes none. */
export const DEFAULT_MAX_TOKENS = 32_768;

const FORMAT_API: Record<ApiFormat, ModelApi> = {
  openai: 'openai-completions',
  anthropic: 'anthropic-messages',
  'openai-response': 'openai-responses',
};

/** The fields read from a bundled vendor catalog row. */
export interface VendorProfile {
  api?: string;
  name?: string;
  reasoning?: boolean;
  input?: string[];
  contextWindow?: number;
  maxTokens?: number;
  thinkingLevelMap?: Record<string, string | null>;
  compat?: Record<string, unknown>;
}

/** Vendor rows from the OpenClaw release the snapshot was taken from. */
export const VENDOR_PROFILES: ReadonlyMap<string, VendorProfile> = new Map(Object.entries(snapshot.models as Record<string, VendorProfile>));
export const VENDOR_PROFILES_FROM: string = snapshot.openclawVersion;

export interface ModelRow {
  id: string;
  name: string;
  /** Set only when it differs from the provider's `openai-completions`. */
  api?: ModelApi;
  /** Set only when it differs from the provider's OpenAI-style base URL. */
  baseUrl?: string;
  reasoning: boolean;
  input: ('text' | 'image')[];
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
  contextWindow: number;
  maxTokens: number;
  thinkingLevelMap?: Record<string, string | null>;
  compat?: Record<string, unknown>;
}

export interface ProviderConfig {
  baseUrl: string;
  api: ModelApi;
  models: ModelRow[];
}

const isClaude = (id: string) => /(^|\/)claude-/i.test(id);

/**
 * The API to send one model on.
 * @param formats - what OpenLux serves the model on.
 * @param preferred - the vendor catalog's API, used while OpenLux serves it.
 * @returns undefined when OpenLux serves the model on none of the APIs used here.
 */
export function pickApi(id: string, formats: readonly ApiFormat[], preferred?: string): ModelApi | undefined {
  const offered = formats.map((f) => FORMAT_API[f]).filter(Boolean);
  if (offered.length === 0) return undefined;
  if (preferred && (offered as string[]).includes(preferred)) return preferred as ModelApi;
  if (isClaude(id) && offered.includes('anthropic-messages')) return 'anthropic-messages';
  if (offered.includes('openai-completions')) return 'openai-completions';
  return APIS.find((api) => offered.includes(api));
}

const UPPER = new Set(['gpt', 'glm', 'oss', 'vl']);
const BRANDS: Record<string, string> = { deepseek: 'DeepSeek', openai: 'OpenAI', minimax: 'MiniMax', chatgpt: 'ChatGPT' };

/**
 * A readable name for a model id that no vendor catalog names, e.g.
 * "claude-sonnet-5-5" → "Claude Sonnet 5.5", "gpt-6.2-astra" → "GPT-6.2 Astra",
 * "deepseek-v4.1-flash" → "DeepSeek V4.1 Flash".
 */
export function humanName(id: string): string {
  const base = id.slice(id.lastIndexOf('/') + 1);
  const words: string[] = [];
  for (const token of base.split(/[-_\s]+/).filter(Boolean)) {
    const prev = words.at(-1);
    // Claude-style versions: "5-5" is 5.5.
    if (/^\d+$/.test(token) && prev !== undefined && /\d$/.test(prev)) {
      words[words.length - 1] = `${prev}.${token}`;
      continue;
    }
    // "GPT-5.5" keeps its hyphen.
    if (/^\d/.test(token) && prev === 'GPT') {
      words[words.length - 1] = `GPT-${token}`;
      continue;
    }
    const lower = token.toLowerCase();
    words.push(BRANDS[lower] ?? (UPPER.has(lower) ? lower.toUpperCase() : token.charAt(0).toUpperCase() + token.slice(1)));
  }
  const name = words.join(' ');
  return name === '' || name === id ? `${id} model` : name;
}

const positive = (n: unknown): number | undefined => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined);

/**
 * One model row.
 * @param origin - API origin without /v1, e.g. https://api.openlux.ai.
 * @returns undefined when OpenLux serves the model on no usable API.
 */
export function toModelRow(origin: string, model: OpenLuxModel, vendor: VendorProfile | undefined = VENDOR_PROFILES.get(model.id)): ModelRow | undefined {
  const api = pickApi(model.id, model.formats, vendor?.api);
  if (!api) return undefined;
  // Thinking levels and wire switches describe one API; they do not carry over to another.
  const sameApi = vendor?.api === api;
  const image = model.input.includes('image') || vendor?.input?.includes('image') === true;
  const reasoning = sameApi && vendor?.reasoning === true;
  const contextWindow = positive(model.contextWindow) ?? positive(vendor?.contextWindow) ?? FALLBACK_CONTEXT_WINDOW;
  const maxTokens = positive(vendor?.maxTokens) ?? Math.min(DEFAULT_MAX_TOKENS, Math.floor(contextWindow / 2));
  const compat = sameApi && vendor?.compat && Object.keys(vendor.compat).length > 0 ? vendor.compat : undefined;
  return {
    id: model.id,
    name: vendor?.name?.trim() || humanName(model.id),
    ...(api === DEFAULT_API ? {} : { api }),
    // The OpenAI routes share the provider's /v1 base; Anthropic Messages wants the bare origin.
    ...(api === 'anthropic-messages' ? { baseUrl: anthropicBaseUrl(origin) } : {}),
    reasoning,
    input: image ? ['text', 'image'] : ['text'],
    // Prices differ by account group and change over time; OpenLux bills the account, not the client.
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow,
    maxTokens: Math.min(maxTokens, contextWindow),
    ...(reasoning && sameApi && vendor?.thinkingLevelMap ? { thinkingLevelMap: vendor.thinkingLevelMap } : {}),
    ...(compat ? { compat } : {}),
  };
}

/** The provider entry for the given models (the live list, or DEFAULT_MODELS). */
export function buildProvider(origin: string, models: readonly OpenLuxModel[] = DEFAULT_MODELS): ProviderConfig {
  const rows: ModelRow[] = [];
  for (const model of models) {
    const row = toModelRow(origin, model);
    if (row) rows.push(row);
  }
  return { baseUrl: openAIBaseUrl(origin), api: DEFAULT_API, models: rows };
}

/** Model picked by default after sign-in: the most used OpenLux model. */
export const DEFAULT_MODEL_ID: string = DEFAULT_MODELS[0]!.id;
