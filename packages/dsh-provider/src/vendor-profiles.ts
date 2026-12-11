/**
 * Vendor model profiles from the pi-ai model catalog that ships with DSH.
 *
 * OpenLux serves models under their vendors' own ids (claude-sonnet-5-5, gpt-5.5,
 * deepseek-v4-pro), so the catalog entry with the same id tells which thinking levels
 * the model accepts and how its wire format differs from the plain protocol. Reading
 * the catalog the host already ships keeps these facts current with DSH upgrades.
 *
 * Only first-party vendor catalogs are read; resellers carry their own quirks.
 */
import type { VendorProfile } from './profiles.ts';

type CatalogModule = Record<string, unknown>;

// Static specifiers, one per vendor, so a bundler keeps them as external imports.
const VENDORS: (() => Promise<CatalogModule>)[] = [
  () => import('@earendil-works/pi-ai/providers/anthropic.models'),
  () => import('@earendil-works/pi-ai/providers/openai.models'),
  () => import('@earendil-works/pi-ai/providers/google.models'),
  () => import('@earendil-works/pi-ai/providers/deepseek.models'),
  () => import('@earendil-works/pi-ai/providers/xai.models'),
  () => import('@earendil-works/pi-ai/providers/moonshotai.models'),
  () => import('@earendil-works/pi-ai/providers/zai.models'),
  () => import('@earendil-works/pi-ai/providers/minimax.models'),
  () => import('@earendil-works/pi-ai/providers/xiaomi.models'),
  () => import('@earendil-works/pi-ai/providers/mistral.models'),
];

/**
 * Collect chat model entries from catalog modules. Each module exports
 * `<VENDOR>_MODELS` (chat), `<VENDOR>_IMAGE_MODELS` and `<VENDOR>_CLASSIFIER_MODELS`,
 * each a record (or, in some pi-ai versions, an array) of models. Earlier vendors win.
 */
export function collectProfiles(modules: readonly CatalogModule[]): Map<string, VendorProfile> {
  const out = new Map<string, VendorProfile>();
  for (const mod of modules) {
    for (const [name, value] of Object.entries(mod)) {
      if (!name.endsWith('_MODELS') || name.endsWith('_IMAGE_MODELS') || name.endsWith('_CLASSIFIER_MODELS')) continue;
      if (!value || typeof value !== 'object') continue;
      const entries = Array.isArray(value) ? value : Object.values(value);
      for (const entry of entries as Record<string, unknown>[]) {
        const id = entry?.['id'];
        if (typeof id !== 'string' || out.has(id)) continue;
        out.set(id, {
          api: typeof entry['api'] === 'string' ? entry['api'] : undefined,
          reasoning: entry['reasoning'] === true,
          input: Array.isArray(entry['input']) ? (entry['input'] as string[]) : undefined,
          contextWindow: typeof entry['contextWindow'] === 'number' ? entry['contextWindow'] : undefined,
          maxTokens: typeof entry['maxTokens'] === 'number' ? entry['maxTokens'] : undefined,
          thinkingLevelMap: entry['thinkingLevelMap'] && typeof entry['thinkingLevelMap'] === 'object' ? (entry['thinkingLevelMap'] as VendorProfile['thinkingLevelMap']) : undefined,
          compat: entry['compat'] && typeof entry['compat'] === 'object' ? (entry['compat'] as Record<string, unknown>) : undefined,
        });
      }
    }
  }
  return out;
}

let loaded: Promise<Map<string, VendorProfile>> | undefined;

/** The vendor catalog of the installed pi-ai, loaded once. A vendor missing from it is skipped. */
export function vendorProfiles(): Promise<Map<string, VendorProfile>> {
  loaded ??= Promise.all(VENDORS.map((load) => load().catch(() => ({}) as CatalogModule))).then(collectProfiles);
  return loaded;
}
