import { API_KEY_ENV, BASE_URL_ENV, DEFAULT_BASE_URL } from './constants.ts';

export class OpenLuxConfigError extends Error {
  override name = 'OpenLuxConfigError';
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * Validates an API origin: https only (http is allowed for localhost), no credentials,
 * no query or fragment. Returns it without a trailing slash. A trailing `/v1` is removed,
 * because users often paste the OpenAI-style base URL.
 */
export function normalizeBaseUrl(raw: string, label: string = BASE_URL_ENV): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new OpenLuxConfigError(`${label} is not a valid URL`);
  }
  const isLocal = LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) {
    throw new OpenLuxConfigError(`${label} must use https:// (http:// is only allowed for localhost)`);
  }
  if (url.username || url.password) {
    throw new OpenLuxConfigError(`${label} must not contain a username or password`);
  }
  if (url.search || url.hash) {
    throw new OpenLuxConfigError(`${label} must not contain a query string or fragment`);
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '').replace(/\/v1$/, '');
}

/** Accepts "sk-xxx", "xxx" or a pasted "Bearer sk-xxx". Returns undefined when empty. */
export function normalizeApiKey(raw: string | undefined | null): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  const key = raw.trim().replace(/^Bearer\s+/i, '').trim();
  return key === '' ? undefined : key;
}

/** Reads the API key from the environment. */
export function readApiKey(env: Record<string, string | undefined> = process.env): string | undefined {
  return normalizeApiKey(env[API_KEY_ENV]);
}

/** Reads the API origin from the environment, falling back to the default. */
export function readBaseUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env[BASE_URL_ENV]?.trim();
  return raw ? normalizeBaseUrl(raw) : DEFAULT_BASE_URL;
}

/** Shows only the first and last few characters, for messages that must refer to a key. */
export function maskKey(key: string): string {
  if (key.length <= 10) return '***';
  return `${key.slice(0, 5)}...${key.slice(-4)}`;
}
