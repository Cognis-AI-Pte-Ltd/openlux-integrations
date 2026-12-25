/**
 * Where the plugin sends requests. No OpenClaw imports, so the tests can load it.
 */
import { BASE_URL_ENV, DEFAULT_BASE_URL, normalizeBaseUrl } from '@openlux-integrations/shared';
import { PROVIDER_ID } from './models.ts';

/** The subset of the OpenClaw config read here. */
export interface ConfigLike {
  models?: { providers?: Record<string, { baseUrl?: unknown } | undefined> };
}

/**
 * The API origin (no /v1): `models.providers.openlux.baseUrl` in the OpenClaw config,
 * then OPENLUX_BASE_URL, then https://api.openlux.ai. Must be https (http only for
 * localhost); a trailing /v1 is accepted. Throws on an invalid address rather than
 * sending the key somewhere the user did not mean.
 */
export function resolveOrigin(env: Record<string, string | undefined>, config: ConfigLike | undefined): string {
  const configured = config?.models?.providers?.[PROVIDER_ID]?.baseUrl;
  if (typeof configured === 'string' && configured.trim()) {
    return normalizeBaseUrl(configured, `models.providers.${PROVIDER_ID}.baseUrl`);
  }
  const fromEnv = env[BASE_URL_ENV]?.trim();
  return fromEnv ? normalizeBaseUrl(fromEnv) : DEFAULT_BASE_URL;
}
