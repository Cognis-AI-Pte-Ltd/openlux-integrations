import { API_FORMATS, type ApiFormat, DEFAULT_BASE_URL } from './constants.ts';
import { describeModel, type OpenLuxModel } from './models.ts';

export class OpenLuxRequestError extends Error {
  override name = 'OpenLuxRequestError';
  readonly status: number | undefined;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

export interface FetchModelsOptions {
  /** API origin, defaults to https://api.openlux.ai. */
  baseUrl?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Injected for tests. */
  fetch?: typeof fetch;
}

interface ApiModel {
  id?: unknown;
  supported_endpoint_types?: unknown;
}

/**
 * Lists the models the given API key can call (GET /v1/models), merged with what the
 * default list knows about each one. The key is only sent in the Authorization header
 * and never appears in error messages.
 */
export async function fetchAvailableModels(apiKey: string, options: FetchModelsOptions = {}): Promise<OpenLuxModel[]> {
  const doFetch = options.fetch ?? fetch;
  const base = options.baseUrl ?? DEFAULT_BASE_URL;
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 15_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

  let res: Response;
  try {
    res = await doFetch(`${base}/v1/models`, {
      headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json' },
      signal,
    });
  } catch (err) {
    const reason = err instanceof Error && err.name === 'TimeoutError' ? 'timed out' : 'failed';
    throw new OpenLuxRequestError(`Request to ${base}/v1/models ${reason}`);
  }
  if (res.status === 401 || res.status === 403) {
    throw new OpenLuxRequestError('The OpenLux API key was rejected. Check OPENLUX_API_KEY.', res.status);
  }
  if (!res.ok) {
    throw new OpenLuxRequestError(`OpenLux model list returned HTTP ${res.status}`, res.status);
  }
  const body = (await res.json().catch(() => null)) as { data?: unknown } | null;
  if (!body || !Array.isArray(body.data)) {
    throw new OpenLuxRequestError('OpenLux model list response has no data');
  }

  const seen = new Set<string>();
  const models: OpenLuxModel[] = [];
  for (const item of body.data as ApiModel[]) {
    if (typeof item?.id !== 'string' || item.id === '' || seen.has(item.id)) continue;
    seen.add(item.id);
    const known = describeModel(item.id);
    const listed = Array.isArray(item.supported_endpoint_types)
      ? API_FORMATS.filter((f: ApiFormat) => (item.supported_endpoint_types as unknown[]).includes(f))
      : [];
    models.push(listed.length > 0 ? { ...known, formats: listed } : known);
  }
  return models;
}
