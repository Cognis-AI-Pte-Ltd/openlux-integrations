import data from '../models.json' with { type: 'json' };
import type { ApiFormat } from './constants.ts';

export type InputModality = 'text' | 'image';

export interface OpenLuxModel {
  /** Model name to send in requests, e.g. "claude-sonnet-5-5". */
  id: string;
  /** Vendor name as shown on the OpenLux website, e.g. "Anthropic". */
  vendor: string | null;
  /** API formats this model can be called with on OpenLux. */
  formats: ApiFormat[];
  input: InputModality[];
  /** True when the catalog marks the model as a thinking model. */
  reasoning: boolean;
  /** Context window in tokens, or null when the catalog does not say. */
  contextWindow: number | null;
}

/** Context window to assume when the catalog does not list one. */
export const FALLBACK_CONTEXT_WINDOW = 128_000;

/**
 * Popular chat models on OpenLux, most used first, generated from the public catalog.
 * Used as the default list; plugins should also offer the models the user's key can call
 * (see fetchAvailableModels).
 */
export const DEFAULT_MODELS: readonly OpenLuxModel[] = data.models as OpenLuxModel[];

/** Date the default list was generated (YYYY-MM-DD). */
export const MODELS_GENERATED_AT: string = data.generatedAt;

export function findModel(id: string): OpenLuxModel | undefined {
  return DEFAULT_MODELS.find((m) => m.id === id);
}

/** Default models callable with the given API format, most used first. */
export function modelsFor(format: ApiFormat): OpenLuxModel[] {
  return DEFAULT_MODELS.filter((m) => m.formats.includes(format));
}

/**
 * Describes a model that is not in the default list, e.g. one returned by /v1/models.
 * Unknown models are assumed to be text-only Chat Completions models.
 */
export function describeModel(id: string): OpenLuxModel {
  return (
    findModel(id) ?? {
      id,
      vendor: null,
      formats: ['openai'],
      input: ['text'],
      reasoning: false,
      contextWindow: null,
    }
  );
}
