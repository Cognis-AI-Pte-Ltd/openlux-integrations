/**
 * OpenLux provider for OpenClaw.
 *
 * Signs in with an OpenLux API key (OPENLUX_API_KEY, `--openlux-api-key`, or the
 * onboarding prompt) and lists the chat models that key can call, read live from
 * GET /v1/models. When the list cannot be read, the built-in list of popular models
 * is offered instead. Claude models go out on Anthropic Messages, GPT models on the
 * Responses API where their vendor uses it, everything else on Chat Completions.
 *
 * Only the public SDK subpaths `plugin-entry` and `provider-auth` are used.
 */
import { API_KEY_ENV, fetchAvailableModels, signupUrl, type OpenLuxModel } from '@openlux-integrations/shared';
import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { createProviderApiKeyAuthMethod } from 'openclaw/plugin-sdk/provider-auth';
import { buildProvider, DEFAULT_MODEL_ID, PROVIDER_ID, PROVIDER_LABEL } from './models.ts';
import { resolveOrigin, type ConfigLike } from './settings.ts';

interface CatalogContext {
  signal?: AbortSignal;
  config?: ConfigLike;
  env: Record<string, string | undefined>;
  resolveProviderApiKey(providerId?: string): { apiKey: string | undefined; discoveryApiKey?: string };
}

const SIGNUP_URL = signupUrl('openclaw');

/** The account's chat models, or undefined when they cannot be read. */
async function liveModels(origin: string, key: string | undefined, signal: AbortSignal | undefined): Promise<OpenLuxModel[] | undefined> {
  // No usable key value here (for example a key kept in a secret store): use the built-in list.
  if (!key) return undefined;
  try {
    const models = await fetchAvailableModels(key, { baseUrl: origin, ...(signal ? { signal } : {}) });
    return models.length > 0 ? models : undefined;
  } catch {
    // Offline, rejected key or a gateway error: the built-in list keeps the picker usable,
    // and the request itself reports the real error.
    return undefined;
  }
}

export default definePluginEntry({
  id: PROVIDER_ID,
  name: PROVIDER_LABEL,
  description: 'OpenLux model gateway: Claude, GPT, Gemini, DeepSeek and more with one API key.',
  register(api: { registerProvider(provider: unknown): void }) {
    api.registerProvider({
      id: PROVIDER_ID,
      label: PROVIDER_LABEL,
      docsPath: '/providers/openlux',
      envVars: [API_KEY_ENV],
      auth: [
        createProviderApiKeyAuthMethod({
          providerId: PROVIDER_ID,
          methodId: 'api-key',
          label: 'OpenLux API key',
          hint: 'One key for Claude, GPT, Gemini, DeepSeek and more',
          optionKey: 'openluxApiKey',
          flagName: '--openlux-api-key',
          envVar: API_KEY_ENV,
          promptMessage: 'Enter your OpenLux API key',
          noteTitle: 'OpenLux',
          noteMessage: `Create a key at ${SIGNUP_URL}`,
          defaultModel: `${PROVIDER_ID}/${DEFAULT_MODEL_ID}`,
        }),
      ],
      catalog: {
        order: 'simple',
        run: async (ctx: CatalogContext) => {
          const { apiKey, discoveryApiKey } = ctx.resolveProviderApiKey(PROVIDER_ID);
          if (!apiKey) return null;
          const origin = resolveOrigin(ctx.env, ctx.config);
          const models = await liveModels(origin, discoveryApiKey, ctx.signal);
          return { provider: { ...buildProvider(origin, models), apiKey } };
        },
      },
      // Offline rows for display-only surfaces; no network and no key.
      staticCatalog: {
        order: 'simple',
        run: async (ctx: CatalogContext) => ({ provider: buildProvider(resolveOrigin(ctx.env, ctx.config)) }),
      },
    });
  },
});
