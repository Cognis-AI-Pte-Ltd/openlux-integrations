/**
 * Plugin settings and log hygiene, kept apart from the host imports so they can be
 * tested without DSH installed.
 */
import { normalizeBaseUrl } from '@openlux-integrations/shared';
import type { ModelOverride } from './profiles.ts';
import { DEFAULT_ORIGIN, DISPLAY_NAME, KEY_REF, ROUTE } from './route.ts';

export interface RouteSettings {
  displayName: string;
  origin: string;
  apiKeyEnv: string;
  headers: Record<string, string>;
  models: ModelOverride[];
}

/** Merge the shipped defaults with the stored configuration. */
export function resolveSettings(raw: any): RouteSettings {
  const conf = raw?.sites?.[ROUTE] ?? {};
  return {
    displayName: (typeof conf.displayName === 'string' && conf.displayName) || DISPLAY_NAME,
    origin: normalizeBaseUrl(typeof conf.baseURL === 'string' && conf.baseURL ? conf.baseURL : DEFAULT_ORIGIN),
    apiKeyEnv: (typeof conf.apiKeyEnv === 'string' && conf.apiKeyEnv) || KEY_REF,
    headers: { ...(conf.headers ?? {}) },
    models: Array.isArray(conf.models) ? conf.models.filter((m: any) => m && typeof m.id === 'string' && m.id) : [],
  };
}

/** Replace anything that looks like an OpenLux key before a message is logged. */
export function redact(text: unknown, secret?: string): string {
  let out = String(text ?? '');
  if (secret) out = out.split(secret).join('<redacted>');
  return out.replace(/sk-[A-Za-z0-9_-]{12,}/g, 'sk-<redacted>');
}

/**
 * Whether this profile already serves OpenLux through the built-in adapter, as the
 * OpenLux desktop app does. Best effort: when the settings cannot be read yet, the
 * route is registered and the user simply sees one more OpenLux group.
 */
export function desktopServesOpenLux(settings: any): boolean {
  try {
    const entry = settings?.describe?.()?.find?.((e: any) => e?.ns === 'llm-pi-ai');
    const route = entry?.value?.providers?.openlux;
    return typeof route?.baseURL === 'string' && route.baseURL.includes('/desktop/v1');
  } catch {
    return false;
  }
}
