/**
 * What OpenLux offers one key: the chat models from GET /v1/models.
 *
 * A cached list is served at once; past its TTL it is still served and refreshed in the
 * background. The last good list is kept on disk so a restart serves models at once and
 * survives the API being unreachable at boot. The disk copy holds model facts only; the
 * key is represented by a one-way digest, used to tell whether the copy was fetched with
 * the key now in use.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fetchAvailableModels, OpenLuxRequestError, type OpenLuxModel } from '@openlux-integrations/shared';

export const DEFAULT_TTL_MS = 10 * 60 * 1000;
/** How soon a failed refresh is tried again. */
const RETRY_MS = 30 * 1000;

export interface CatalogList {
  fetchedAt: number;
  models: OpenLuxModel[];
}

export interface CatalogOptions {
  ttlMs?: number;
  /** Directory for the disk copy; omitted keeps none. */
  cacheDir?: string;
  headers?: () => Record<string, string>;
  /** Called when a background refresh changed the model ids. */
  onChange?: () => void;
  /** Called when a refresh fails. */
  onError?: (error: unknown) => void;
  fetch?: typeof fetch;
  now?: () => number;
}

interface Entry {
  at: number;
  value: CatalogList;
  failed?: boolean;
}

function digest(origin: string, apiKey: string): string {
  return createHash('sha256').update(`openlux-dsh-catalog:${origin}:${apiKey}`).digest('hex').slice(0, 16);
}

/** Stops waiting when the caller's signal aborts, without cancelling the shared request. */
function raceAbort<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

const ids = (list: CatalogList) => list.models.map((m) => m.id).join('\n');

export class Catalog {
  ttlMs: number;
  private readonly options: CatalogOptions;
  private readonly lists = new Map<string, Entry>();
  private readonly inflight = new Map<string, Promise<CatalogList>>();

  constructor(options: CatalogOptions = {}) {
    this.options = options;
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  invalidate(): void {
    this.lists.clear();
  }

  /** Resolves once every refresh in flight has finished. */
  async settled(): Promise<void> {
    await Promise.allSettled([...this.inflight.values()]);
  }

  private diskFile(): string | undefined {
    return this.options.cacheDir && path.join(this.options.cacheDir, 'models.json');
  }

  private loadDisk(key: string): CatalogList | undefined {
    const file = this.diskFile();
    if (!file) return undefined;
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as { key?: string; fetchedAt?: number; models?: OpenLuxModel[] };
      if (saved.key !== key || !Array.isArray(saved.models) || typeof saved.fetchedAt !== 'number') return undefined;
      return { fetchedAt: saved.fetchedAt, models: saved.models };
    } catch {
      return undefined;
    }
  }

  private saveDisk(key: string, value: CatalogList): void {
    const file = this.diskFile();
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ key, ...value }), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch {
      // A cache that cannot be written only makes the next start slower.
    }
  }

  private dropDisk(): void {
    const file = this.diskFile();
    if (file) fs.rmSync(file, { force: true });
  }

  /**
   * The chat models this key can call.
   * @param force - always ask the API and report its failure.
   */
  async get(origin: string, apiKey: string, { signal, force = false }: { signal?: AbortSignal; force?: boolean } = {}): Promise<CatalogList> {
    const key = digest(origin, apiKey);
    let hit = this.lists.get(key);
    if (!hit && !force) {
      const saved = this.loadDisk(key);
      if (saved) {
        hit = { at: -Infinity, value: saved };
        this.lists.set(key, hit);
      }
    }
    if (hit && !force) {
      if (this.now() - hit.at >= (hit.failed ? RETRY_MS : this.ttlMs)) this.refresh(origin, apiKey, key).catch(() => {});
      return hit.value;
    }
    return raceAbort(this.refresh(origin, apiKey, key), signal);
  }

  /** One shared refresh per key, bound to no caller's signal. */
  private refresh(origin: string, apiKey: string, key: string): Promise<CatalogList> {
    const running = this.inflight.get(key);
    if (running) return running;
    const task = (async () => {
      const hit = this.lists.get(key);
      try {
        const models = await fetchAvailableModels(apiKey, {
          baseUrl: origin,
          ...(this.options.headers ? { headers: this.options.headers() } : {}),
          ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
        });
        const value = { fetchedAt: this.now(), models };
        this.lists.set(key, { at: this.now(), value });
        this.saveDisk(key, value);
        if (hit && ids(hit.value) !== ids(value)) this.options.onChange?.();
        return value;
      } catch (error) {
        // A revoked key must not keep a full model picker.
        if (error instanceof OpenLuxRequestError && (error.status === 401 || error.status === 403)) {
          this.lists.delete(key);
          this.dropDisk();
        } else if (hit) {
          this.lists.set(key, { at: this.now(), value: hit.value, failed: true });
        }
        this.options.onError?.(error);
        throw error;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, task);
    return task;
  }
}
