/**
 * Turning one OpenLux model into the pi-ai model DSH serves.
 *
 * Every fact comes from the first source that has it:
 *
 *   1. the user's override for that model id (`sites.openlux-api.models`);
 *   2. what OpenLux publishes: the API formats in /v1/models, and the image input,
 *      thinking flag and context window in the shared default list;
 *   3. the vendor's entry in the pi-ai model catalog that ships with DSH (thinking
 *      levels and wire-format switches), used only when the model is sent on the same
 *      API the catalog entry describes;
 *   4. a conservative default: text only, no thinking levels, 128K context.
 *
 * Unknown models are offered plain on purpose: DSH refuses a thinking level a model did
 * not advertise, and a provider rejects an image it cannot read.
 */
import { anthropicBaseUrl, FALLBACK_CONTEXT_WINDOW, openAIBaseUrl, type ApiFormat, type OpenLuxModel } from '@openlux-integrations/shared';

export const APIS = ['openai-completions', 'anthropic-messages', 'openai-responses'] as const;
export type PiApi = (typeof APIS)[number];
export const LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Level = (typeof LEVELS)[number];
export const DEFAULT_MAX_TOKENS = 32_768;

const FORMAT_API: Record<ApiFormat, PiApi> = {
  openai: 'openai-completions',
  anthropic: 'anthropic-messages',
  'openai-response': 'openai-responses',
};

/**
 * Wire-format switches taken from a vendor catalog entry. Others (hosted tool search,
 * grammar tools, fallback models) describe the vendor's own platform, not a gateway.
 */
const PORTABLE_COMPAT = new Set([
  'forceAdaptiveThinking',
  'maxTokensField',
  'requiresReasoningContentOnAssistantMessages',
  'supportsDeveloperRole',
  'supportsMidConvoEffort',
  'supportsMidConvoSystemMessages',
  'supportsMidConvoToolChanges',
  'supportsReasoningEffort',
  'supportsStore',
  'supportsStrictMode',
  'supportsStrictTools',
  'supportsTemperature',
  'thinkingFormat',
]);

/** The fields read from a pi-ai catalog entry. */
export interface VendorProfile {
  api?: string;
  reasoning?: boolean;
  input?: string[];
  contextWindow?: number;
  maxTokens?: number;
  thinkingLevelMap?: Partial<Record<Level, string | null>>;
  compat?: Record<string, unknown>;
}

/** A user's override for one model id. */
export interface ModelOverride {
  id: string;
  name?: string;
  contextWindow?: number;
  maxTokens?: number;
  input?: ('text' | 'image')[];
  reasoningLevels?: Level[];
  api?: PiApi;
}

export interface PiModel {
  id: string;
  name: string;
  api: PiApi;
  provider: string;
  baseUrl: string;
  reasoning: boolean;
  input: ('text' | 'image')[];
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
  contextWindow: number;
  maxTokens: number;
  thinkingLevelMap?: Partial<Record<Level, string | null>>;
  compat?: Record<string, unknown>;
}

export interface ResolvedModel {
  model: PiModel;
  /** The output cap the user pinned, if any. */
  pinnedMaxTokens: number | undefined;
}

const isClaude = (id: string) => /(^|\/)claude/i.test(id);

/**
 * The API to send one model on.
 * @param formats - what OpenLux serves the model on.
 * @param preferred - the user's or the vendor catalog's choice, used while OpenLux serves it.
 * @returns undefined when OpenLux serves the model on none of the APIs DSH can drive.
 */
export function pickApi(id: string, formats: readonly ApiFormat[], preferred?: string): PiApi | undefined {
  const offered = formats.map((f) => FORMAT_API[f]).filter(Boolean);
  if (offered.length === 0) return undefined;
  if (preferred && (offered as string[]).includes(preferred)) return preferred as PiApi;
  if (isClaude(id) && offered.includes('anthropic-messages')) return 'anthropic-messages';
  if (offered.includes('openai-completions')) return 'openai-completions';
  return APIS.find((api) => offered.includes(api));
}

function levelMap(levels: readonly Level[]): Record<Level, Level | null> {
  const allowed = new Set(levels);
  return Object.fromEntries(LEVELS.map((level) => [level, allowed.has(level) ? level : null])) as Record<Level, Level | null>;
}

function portableCompat(compat: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!compat) return undefined;
  const kept = Object.fromEntries(Object.entries(compat).filter(([key]) => PORTABLE_COMPAT.has(key)));
  return Object.keys(kept).length > 0 ? kept : undefined;
}

const positive = (n: unknown): number | undefined => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined);

/**
 * Resolve one model.
 * @param route - the provider route id.
 * @param origin - API origin without /v1, e.g. https://api.openlux.ai.
 * @param model - the model as OpenLux describes it.
 * @param vendor - the pi-ai catalog entry with the same id, if any.
 * @param override - the user's override for this id, if any.
 */
export function resolveModel(
  route: string,
  origin: string,
  model: OpenLuxModel,
  vendor: VendorProfile | undefined,
  override: ModelOverride | undefined,
): ResolvedModel | undefined {
  const api = pickApi(model.id, model.formats, override?.api ?? vendor?.api);
  if (!api) return undefined;
  // Thinking levels and wire switches describe one API; they do not carry over to another.
  const sameApi = vendor?.api === api;

  const vendorInput = vendor?.input?.filter((m): m is 'text' | 'image' => m === 'text' || m === 'image');
  const input = override?.input?.length ? override.input : model.input.includes('image') || vendorInput?.includes('image') ? ['text', 'image'] as ('text' | 'image')[] : ['text'] as ('text' | 'image')[];

  const levels = override?.reasoningLevels;
  const reasoning = levels ? levels.some((l) => l !== 'off') : sameApi && vendor?.reasoning === true;
  const thinkingLevelMap = levels ? levelMap(levels) : sameApi ? vendor?.thinkingLevelMap : undefined;
  const compat = sameApi ? portableCompat(vendor?.compat) : undefined;

  const contextWindow = positive(override?.contextWindow) ?? positive(model.contextWindow) ?? positive(vendor?.contextWindow) ?? FALLBACK_CONTEXT_WINDOW;
  // pi-ai sends this as the output cap when the caller names none, so an unsized model gets a modest one.
  const maxTokens = positive(override?.maxTokens) ?? positive(vendor?.maxTokens) ?? Math.min(DEFAULT_MAX_TOKENS, Math.floor(contextWindow / 2));

  return {
    pinnedMaxTokens: positive(override?.maxTokens),
    model: {
      id: model.id,
      name: override?.name || model.id,
      api,
      provider: route,
      baseUrl: api === 'anthropic-messages' ? anthropicBaseUrl(origin) : openAIBaseUrl(origin),
      reasoning,
      input,
      // Prices differ by account group and change over time; OpenLux bills the account, not the client.
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow,
      maxTokens: Math.min(maxTokens, contextWindow),
      ...(reasoning && thinkingLevelMap ? { thinkingLevelMap } : {}),
      ...(compat ? { compat } : {}),
    },
  };
}
