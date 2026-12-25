/** Default API origin. The OpenAI-compatible routes live under `/v1`, the Anthropic Messages route is `/v1/messages`. */
export const DEFAULT_BASE_URL = 'https://api.openlux.ai';

/** Website origin, used for sign-up and key-console links. */
export const SITE_URL = 'https://www.openlux.ai';

/** Where users create API keys. */
export const KEY_CONSOLE_URL = `${SITE_URL}/console/token`;

/** Environment variable the plugins read the API key from. */
export const API_KEY_ENV = 'OPENLUX_API_KEY';

/** Optional override of the API origin, e.g. for a self-hosted proxy. Must be https. */
export const BASE_URL_ENV = 'OPENLUX_BASE_URL';

/** Placeholder used in docs and examples. Never a real key. */
export const KEY_PLACEHOLDER = 'sk-your-openlux-key';

/**
 * API formats a model can be called with, named as in the OpenLux catalog.
 * - `openai`: Chat Completions, POST /v1/chat/completions
 * - `openai-response`: Responses, POST /v1/responses
 * - `anthropic`: Messages, POST /v1/messages (accepts `x-api-key` or `Authorization: Bearer`)
 */
export const API_FORMATS = ['openai', 'openai-response', 'anthropic'] as const;
export type ApiFormat = (typeof API_FORMATS)[number];

/** Path of each format, relative to the API origin. */
export const API_PATHS: Record<ApiFormat, string> = {
  openai: '/v1/chat/completions',
  'openai-response': '/v1/responses',
  anthropic: '/v1/messages',
};

/** Base URL that OpenAI SDKs expect (they append /chat/completions or /responses). */
export function openAIBaseUrl(origin: string = DEFAULT_BASE_URL): string {
  return `${origin}/v1`;
}

/** Base URL that Anthropic SDKs expect (they append /v1/messages). */
export function anthropicBaseUrl(origin: string = DEFAULT_BASE_URL): string {
  return origin;
}
