import { useEffect, useMemo, useSyncExternalStore } from 'react';

export type AnalyticsFormat = 'png' | 'svg';
export type AnalyticsEventName = 'visit' | 'export_png' | 'export_svg';
export type AnalyticsConsent = 'unknown' | 'granted' | 'denied';

export interface AnalyticsConfig {
  enabled: boolean;
  endpoint: string;
  productionHost: string;
}

export interface RawAnalyticsEnv {
  VITE_ANALYTICS_ENABLED?: string;
  VITE_ANALYTICS_ENDPOINT?: string;
  VITE_ANALYTICS_PRODUCTION_HOST?: string;
}

export interface AnalyticsLocation {
  protocol: string;
  hostname: string;
  port: string;
}

export interface AnalyticsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AnalyticsClientDeps {
  storage?: AnalyticsStorage | null;
  fetch?: (input: string, init: RequestInit) => Promise<Response>;
  randomUUID?: () => string;
  now?: () => number;
  isOnline?: () => boolean;
  addOnlineListener?: (listener: () => void) => () => void;
  schedule?: (callback: () => void, delayMs: number) => unknown;
  cancelSchedule?: (handle: unknown) => void;
}

export interface AnalyticsClient {
  readonly enabled: boolean;
  getConsent(): AnalyticsConsent;
  subscribe(listener: () => void): () => void;
  allow(): void;
  decline(): void;
  recordVisit(): void;
  trackExport(format: AnalyticsFormat): void;
  flush(): void;
  dispose(): void;
}

export const ANALYTICS_EVENTS_PATH = '/v1/events';
export const ANALYTICS_CONSENT_KEY = 'bobbys-post-lab:analytics:consent:v1';
export const ANALYTICS_VISITOR_KEY = 'bobbys-post-lab:analytics:visitor:v1';
export const ANALYTICS_VISITOR_TTL_MS = 90 * 24 * 60 * 60 * 1000;
export const ANALYTICS_MAX_QUEUE = 20;
export const ANALYTICS_MAX_ATTEMPTS = 3;
export const ANALYTICS_RETRY_DELAYS_MS = [1500, 5000] as const;

const DISABLED_CONFIG: AnalyticsConfig = Object.freeze({
  enabled: false,
  endpoint: '',
  productionHost: '',
});

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HOSTNAME_PATTERN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function isPublicHostname(host: string): boolean {
  if (!host || host.length > 253) return false;
  const lower = host.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.localhost') || lower.endsWith('.local')) {
    return false;
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(lower)) return false;
  if (lower.includes(':') || lower.includes('[') || lower.includes(']')) return false;
  return HOSTNAME_PATTERN.test(lower);
}

function parseProductionHost(raw: string | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const host = raw.trim().toLowerCase();
  return isPublicHostname(host) ? host : null;
}

function parseEndpoint(raw: string | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password || url.search || url.hash || url.port) return null;
  if (url.pathname !== ANALYTICS_EVENTS_PATH) return null;
  if (!isPublicHostname(url.hostname)) return null;
  if (value !== url.origin + ANALYTICS_EVENTS_PATH) return null;
  return url.origin + ANALYTICS_EVENTS_PATH;
}

/**
 * Resolves the build-time analytics configuration. Any missing, malformed or
 * non-production input fails closed to a disabled configuration.
 */
export function resolveAnalyticsConfig(
  rawEnv: RawAnalyticsEnv | null | undefined,
  location: AnalyticsLocation | null | undefined,
  isProd: boolean,
): AnalyticsConfig {
  if (!rawEnv || isProd !== true) return DISABLED_CONFIG;
  const enabledRaw = rawEnv.VITE_ANALYTICS_ENABLED;
  if (typeof enabledRaw !== 'string' || enabledRaw.trim().toLowerCase() !== 'true') {
    return DISABLED_CONFIG;
  }
  const endpoint = parseEndpoint(rawEnv.VITE_ANALYTICS_ENDPOINT);
  const productionHost = parseProductionHost(rawEnv.VITE_ANALYTICS_PRODUCTION_HOST);
  if (!endpoint || !productionHost || !location) return DISABLED_CONFIG;
  if (location.protocol !== 'https:') return DISABLED_CONFIG;
  if (location.port !== '') return DISABLED_CONFIG;
  if (location.hostname.toLowerCase() !== productionHost) return DISABLED_CONFIG;
  return { enabled: true, endpoint, productionHost };
}

function readBrowserLocation(): AnalyticsLocation | null {
  try {
    if (typeof window === 'undefined' || !window.location) return null;
    return {
      protocol: window.location.protocol,
      hostname: window.location.hostname,
      port: window.location.port,
    };
  } catch {
    return null;
  }
}

function readBuildEnv(): { isProd: boolean; env: RawAnalyticsEnv } {
  let isProd = false;
  let enabled: string | undefined;
  let endpoint: string | undefined;
  let productionHost: string | undefined;
  try {
    isProd = import.meta.env.PROD === true;
    enabled = import.meta.env.VITE_ANALYTICS_ENABLED;
    endpoint = import.meta.env.VITE_ANALYTICS_ENDPOINT;
    productionHost = import.meta.env.VITE_ANALYTICS_PRODUCTION_HOST;
  } catch {
    return { isProd: false, env: {} };
  }
  return {
    isProd,
    env: {
      VITE_ANALYTICS_ENABLED: enabled,
      VITE_ANALYTICS_ENDPOINT: endpoint,
      VITE_ANALYTICS_PRODUCTION_HOST: productionHost,
    },
  };
}

export function getBrowserAnalyticsConfig(): AnalyticsConfig {
  const { isProd, env } = readBuildEnv();
  return resolveAnalyticsConfig(env, readBrowserLocation(), isProd);
}

const noop = (): void => {};

interface VisitorRecord {
  id: string;
  lastUsedAt: number;
}

interface QueuedEvent {
  event: AnalyticsEventName;
  eventId: string;
  visitorId: string;
  attempts: number;
}

const disabledAnalyticsClient: AnalyticsClient = Object.freeze({
  enabled: false,
  getConsent: () => 'unknown',
  subscribe: () => noop,
  allow: noop,
  decline: noop,
  recordVisit: noop,
  trackExport: noop,
  flush: noop,
  dispose: noop,
});

function getDefaultStorage(): AnalyticsStorage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function addDefaultOnlineListener(listener: () => void): () => void {
  try {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return noop;
    }
    window.addEventListener('online', listener);
    return () => {
      try {
        window.removeEventListener('online', listener);
      } catch {
        // Ignore teardown failures.
      }
    };
  } catch {
    return noop;
  }
}

function defaultSchedule(callback: () => void, delayMs: number): unknown {
  if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
    return window.setTimeout(callback, delayMs);
  }
  return setTimeout(callback, delayMs);
}

function defaultCancelSchedule(handle: unknown): void {
  try {
    if (typeof window !== 'undefined' && typeof window.clearTimeout === 'function') {
      window.clearTimeout(handle as number);
    } else {
      clearTimeout(handle as ReturnType<typeof setTimeout>);
    }
  } catch {
    // Ignore cancellation failures.
  }
}

function defaultFetch(input: string, init: RequestInit): Promise<Response> {
  return globalThis.fetch(input, init);
}

function defaultIsOnline(): boolean {
  try {
    return typeof navigator === 'undefined' || navigator.onLine !== false;
  } catch {
    return true;
  }
}

function defaultRandomUUID(): string {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
    return cryptoObject.randomUUID();
  }
  if (cryptoObject && typeof cryptoObject.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObject.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  throw new Error('Secure randomness is unavailable.');
}

function parseConsent(raw: string | null): AnalyticsConsent {
  if (raw === 'granted') return 'granted';
  if (raw === 'denied') return 'denied';
  return 'unknown';
}

function parseVisitor(raw: string | null, nowMs: number): VisitorRecord | null {
  if (!raw) return null;
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
    const record = data as Record<string, unknown>;
    const id = record.id;
    const lastUsedAt = record.lastUsedAt;
    if (typeof id !== 'string' || !UUID_V4.test(id)) return null;
    if (typeof lastUsedAt !== 'number' || !Number.isFinite(lastUsedAt)) return null;
    if (lastUsedAt > nowMs) return null;
    if (nowMs - lastUsedAt >= ANALYTICS_VISITOR_TTL_MS) return null;
    return { id: id.toLowerCase(), lastUsedAt };
  } catch {
    return null;
  }
}

export function createAnalyticsClient(
  config: AnalyticsConfig,
  deps?: AnalyticsClientDeps,
): AnalyticsClient {
  if (!config || config.enabled !== true) return disabledAnalyticsClient;

  const storage =
    deps !== undefined && Object.prototype.hasOwnProperty.call(deps, 'storage')
      ? (deps.storage ?? null)
      : getDefaultStorage();
  const fetchFn = deps?.fetch ?? defaultFetch;
  const randomUUID = deps?.randomUUID ?? defaultRandomUUID;
  const nowFn = deps?.now ?? (() => Date.now());
  const isOnlineFn = deps?.isOnline ?? defaultIsOnline;
  const addOnlineListener = deps?.addOnlineListener ?? addDefaultOnlineListener;
  const scheduleFn = deps?.schedule ?? defaultSchedule;
  const cancelScheduleFn = deps?.cancelSchedule ?? defaultCancelSchedule;

  function safeGet(key: string): string | null {
    try {
      return storage ? storage.getItem(key) : null;
    } catch {
      return null;
    }
  }

  function safeSet(key: string, value: string): void {
    try {
      storage?.setItem(key, value);
    } catch {
      // Storage can be denied or full; analytics stays in-memory only.
    }
  }

  function safeRemove(key: string): void {
    try {
      storage?.removeItem(key);
    } catch {
      // Ignore storage failures.
    }
  }

  let consent: AnalyticsConsent = parseConsent(safeGet(ANALYTICS_CONSENT_KEY));
  let visitor: VisitorRecord | null | undefined = undefined;
  let allowReuseStoredVisitor = consent === 'granted';
  if (consent !== 'granted') {
    safeRemove(ANALYTICS_VISITOR_KEY);
    visitor = null;
  }

  let visitQueuedForSession = false;
  let disposed = false;
  let generation = 0;
  let pending: QueuedEvent[] = [];
  let inFlight = false;
  let activeController: AbortController | null = null;
  let retryPending = false;
  let retryHandle: unknown = null;
  const listeners = new Set<() => void>();

  function newUuid(): string {
    return String(randomUUID()).toLowerCase();
  }

  function getVisitorId(): string | null {
    if (consent !== 'granted') return null;
    const currentTime = nowFn();
    if (visitor === undefined) {
      if (allowReuseStoredVisitor) {
        visitor = parseVisitor(safeGet(ANALYTICS_VISITOR_KEY), currentTime);
      } else {
        visitor = null;
      }
      allowReuseStoredVisitor = false;
    }
    if (!visitor || !UUID_V4.test(visitor.id)) {
      const generated = newUuid();
      if (!UUID_V4.test(generated)) return null;
      visitor = { id: generated, lastUsedAt: currentTime };
    } else {
      visitor = { id: visitor.id, lastUsedAt: currentTime };
    }
    safeSet(ANALYTICS_VISITOR_KEY, JSON.stringify(visitor));
    return visitor.id;
  }

  function notify(): void {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // A listener must not break consent changes or other listeners.
      }
    }
  }

  function cancelRetry(): void {
    if (!retryPending) {
      retryHandle = null;
      return;
    }
    retryPending = false;
    const handle = retryHandle;
    retryHandle = null;
    if (handle !== null && handle !== undefined) {
      try {
        cancelScheduleFn(handle);
      } catch {
        // Ignore cancellation failures.
      }
    }
  }

  function scheduleRetry(attempts: number): boolean {
    if (retryPending || disposed) return false;
    const delay =
      ANALYTICS_RETRY_DELAYS_MS[
        Math.min(Math.max(attempts - 1, 0), ANALYTICS_RETRY_DELAYS_MS.length - 1)
      ];
    const myGeneration = generation;
    retryPending = true;
    try {
      const handle = scheduleFn(() => {
        if (disposed || generation !== myGeneration) return;
        retryPending = false;
        retryHandle = null;
        runPump();
      }, delay);
      if (retryPending) retryHandle = handle;
      return true;
    } catch {
      retryPending = false;
      retryHandle = null;
      return false;
    }
  }

  function onlineNow(): boolean {
    try {
      return isOnlineFn() !== false;
    } catch {
      return true;
    }
  }

  async function pump(): Promise<void> {
    if (disposed || consent !== 'granted' || inFlight || retryPending) return;
    if (!onlineNow() || pending.length === 0) return;
    const item = pending.shift();
    if (!item) return;
    const myGeneration = generation;
    inFlight = true;
    item.attempts += 1;
    const controller = new AbortController();
    activeController = controller;
    let outcome: 'ok' | 'retry' | 'drop' | null = null;
    try {
      const response = await fetchFn(config.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: item.event,
          eventId: item.eventId,
          visitorId: item.visitorId,
        }),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        keepalive: true,
        signal: controller.signal,
      });
      if (disposed || generation !== myGeneration) return;
      outcome = response.ok ? 'ok' : response.status >= 500 ? 'retry' : 'drop';
      try {
        const body = response.body;
        if (body && typeof body.cancel === 'function') {
          void body.cancel().catch(() => {});
        }
      } catch {
        // The response outcome is already known.
      }
    } catch {
      if (disposed || generation !== myGeneration) return;
      outcome = 'retry';
    } finally {
      if (generation === myGeneration) {
        inFlight = false;
        if (activeController === controller) activeController = null;
      }
    }
    if (disposed || generation !== myGeneration || outcome === null) return;
    if (outcome === 'retry' && item.attempts < ANALYTICS_MAX_ATTEMPTS) {
      if (pending.length < ANALYTICS_MAX_QUEUE) {
        pending.unshift(item);
        if (!scheduleRetry(item.attempts)) {
          const index = pending.indexOf(item);
          if (index >= 0) pending.splice(index, 1);
        }
      }
    }
    runPump();
  }

  function runPump(): void {
    void pump().catch(() => {});
  }

  function enqueue(event: AnalyticsEventName): void {
    if (disposed || consent !== 'granted') return;
    const visitorId = getVisitorId();
    if (!visitorId) return;
    const eventId = newUuid();
    if (!UUID_V4.test(eventId)) return;
    if (pending.length >= ANALYTICS_MAX_QUEUE) pending.shift();
    pending.push({ event, eventId, visitorId, attempts: 0 });
    runPump();
  }

  function allow(): void {
    if (disposed) return;
    try {
      const wasGranted = consent === 'granted';
      consent = 'granted';
      safeSet(ANALYTICS_CONSENT_KEY, 'granted');
      if (!wasGranted) {
        visitor = null;
        allowReuseStoredVisitor = false;
        visitQueuedForSession = false;
      }
      notify();
      recordVisit();
    } catch {
      // Analytics must never interrupt editing.
    }
  }

  function decline(): void {
    if (disposed) return;
    try {
      consent = 'denied';
      visitQueuedForSession = false;
      generation += 1;
      cancelRetry();
      pending = [];
      const controller = activeController;
      activeController = null;
      inFlight = false;
      if (controller) {
        try {
          controller.abort();
        } catch {
          // Ignore abort failures.
        }
      }
      visitor = null;
      allowReuseStoredVisitor = false;
      safeSet(ANALYTICS_CONSENT_KEY, 'denied');
      safeRemove(ANALYTICS_VISITOR_KEY);
      notify();
    } catch {
      // Analytics must never interrupt editing.
    }
  }

  function recordVisit(): void {
    if (disposed || consent !== 'granted' || visitQueuedForSession) return;
    try {
      enqueue('visit');
      visitQueuedForSession = true;
    } catch {
      // Ignore analytics failures.
    }
  }

  function trackExport(format: AnalyticsFormat): void {
    if (disposed || consent !== 'granted') return;
    if (format !== 'png' && format !== 'svg') return;
    try {
      enqueue(format === 'png' ? 'export_png' : 'export_svg');
    } catch {
      // Analytics must never affect exports.
    }
  }

  function flush(): void {
    if (disposed || consent !== 'granted') return;
    cancelRetry();
    runPump();
  }

  function subscribe(listener: () => void): () => void {
    if (disposed || typeof listener !== 'function') return noop;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    generation += 1;
    cancelRetry();
    pending = [];
    const controller = activeController;
    activeController = null;
    inFlight = false;
    if (controller) {
      try {
        controller.abort();
      } catch {
        // Ignore abort failures.
      }
    }
    try {
      removeOnlineListener();
    } catch {
      // Ignore listener cleanup failures.
    }
    removeOnlineListener = noop;
    listeners.clear();
  }

  let removeOnlineListener: () => void = noop;
  try {
    const cleanup = addOnlineListener(flush);
    if (typeof cleanup === 'function') removeOnlineListener = cleanup;
  } catch {
    removeOnlineListener = noop;
  }

  return {
    enabled: true,
    getConsent: () => consent,
    subscribe,
    allow,
    decline,
    recordVisit,
    trackExport,
    flush,
    dispose,
  };
}

let browserAnalyticsClient: AnalyticsClient | null = null;

export function getBrowserAnalyticsClient(): AnalyticsClient {
  if (!browserAnalyticsClient) {
    browserAnalyticsClient = createAnalyticsClient(getBrowserAnalyticsConfig());
  }
  return browserAnalyticsClient;
}

export function useAnalytics(): {
  client: AnalyticsClient;
  enabled: boolean;
  consent: AnalyticsConsent;
  trackExport: (format: AnalyticsFormat) => void;
} {
  const client = useMemo(getBrowserAnalyticsClient, []);
  const consent = useSyncExternalStore(
    client.subscribe,
    client.getConsent,
    () => 'unknown' as const,
  );
  useEffect(() => {
    if (client.enabled) client.recordVisit();
  }, [client]);
  return {
    client,
    enabled: client.enabled,
    consent,
    trackExport: client.trackExport,
  };
}
