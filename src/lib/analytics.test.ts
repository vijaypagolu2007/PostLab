import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import {
  ANALYTICS_CONSENT_KEY,
  ANALYTICS_EVENTS_PATH,
  ANALYTICS_MAX_ATTEMPTS,
  ANALYTICS_MAX_QUEUE,
  ANALYTICS_RETRY_DELAYS_MS,
  ANALYTICS_VISITOR_KEY,
  ANALYTICS_VISITOR_TTL_MS,
  createAnalyticsClient,
  getBrowserAnalyticsConfig,
  resolveAnalyticsConfig,
  type AnalyticsConfig,
  type AnalyticsLocation,
  type AnalyticsStorage,
  type RawAnalyticsEnv,
} from './analytics';

const NOW = Date.UTC(2027, 0, 10, 12, 0, 0);
const ENABLED_CONFIG: AnalyticsConfig = {
  enabled: true,
  endpoint: 'https://analytics.postlab.example/v1/events',
  productionHost: 'post-lab-amber.vercel.app',
};
const VALID_LOCATION: AnalyticsLocation = {
  protocol: 'https:',
  hostname: 'post-lab-amber.vercel.app',
  port: '',
};
const VALID_ENV: RawAnalyticsEnv = {
  VITE_ANALYTICS_ENABLED: 'true',
  VITE_ANALYTICS_ENDPOINT: ENABLED_CONFIG.endpoint,
  VITE_ANALYTICS_PRODUCTION_HOST: ENABLED_CONFIG.productionHost,
};
const GRANTED = { [ANALYTICS_CONSENT_KEY]: 'granted' };

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}

function visitorRecord(id: string, lastUsedAt: number): string {
  return JSON.stringify({ id, lastUsedAt });
}

function readStoredVisitor(values: Map<string, string>): { id: string; lastUsedAt: number } | null {
  const raw = values.get(ANALYTICS_VISITOR_KEY);
  return raw ? (JSON.parse(raw) as { id: string; lastUsedAt: number }) : null;
}

type FetchHandler = (url: string, init: RequestInit) => Response | Promise<Response>;

interface FetchCall {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

function createFetchSpy(initialHandler?: FetchHandler) {
  const calls: FetchCall[] = [];
  let handler: FetchHandler = initialHandler ?? (() => new Response(null, { status: 202 }));
  return {
    calls,
    fetch(input: string, init: RequestInit): Promise<Response> {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      calls.push({ url: input, init, body });
      return Promise.resolve().then(() => handler(input, init));
    },
    setHandler(next: FetchHandler): void {
      handler = next;
    },
  };
}

function createMemoryStorage(initial: Record<string, string> = {}) {
  const values = new Map<string, string>(Object.entries(initial));
  const calls: Array<{ op: 'get' | 'set' | 'remove'; key: string }> = [];
  const state = { values, calls, failGet: false, failSet: false, failRemove: false };
  const storage: AnalyticsStorage = {
    getItem(key) {
      calls.push({ op: 'get', key });
      if (state.failGet) throw new Error('storage read denied');
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      calls.push({ op: 'set', key });
      if (state.failSet) throw new Error('quota exceeded');
      values.set(key, value);
    },
    removeItem(key) {
      calls.push({ op: 'remove', key });
      if (state.failRemove) throw new Error('storage write denied');
      values.delete(key);
    },
  };
  return { storage, state };
}

interface ScheduledTask {
  callback: () => void;
  delay: number;
  cancelled: boolean;
  ran: boolean;
}

function createScheduler() {
  const tasks: ScheduledTask[] = [];
  return {
    tasks,
    schedule(callback: () => void, delay: number): unknown {
      const task: ScheduledTask = { callback, delay, cancelled: false, ran: false };
      tasks.push(task);
      return task;
    },
    cancel(handle: unknown): void {
      (handle as ScheduledTask).cancelled = true;
    },
    runNext(): ScheduledTask {
      const task = tasks.find((item) => !item.cancelled && !item.ran);
      assert.ok(task, 'expected a pending scheduled task');
      task.ran = true;
      task.callback();
      return task;
    },
  };
}

function createHarness(
  options: {
    config?: AnalyticsConfig;
    initialStorage?: Record<string, string>;
    now?: number;
    online?: boolean;
    handler?: FetchHandler;
    storageFailures?: { failGet?: boolean; failSet?: boolean; failRemove?: boolean };
    scheduleThrows?: boolean;
  } = {},
) {
  const { storage, state } = createMemoryStorage(options.initialStorage);
  Object.assign(state, options.storageFailures ?? {});
  const scheduler = createScheduler();
  const fetchSpy = createFetchSpy(options.handler);
  let now = options.now ?? NOW;
  let online = options.online ?? true;
  let onlineListener: (() => void) | null = null;
  let onlineCleanupCalls = 0;
  let nextId = 0;
  const uuidCalls: string[] = [];
  const randomUUID = (): string => {
    const value = uuid(++nextId);
    uuidCalls.push(value);
    return value;
  };
  const client = createAnalyticsClient(options.config ?? ENABLED_CONFIG, {
    storage,
    fetch: fetchSpy.fetch,
    randomUUID,
    now: () => now,
    isOnline: () => online,
    addOnlineListener: (listener) => {
      onlineListener = listener;
      return () => {
        onlineCleanupCalls += 1;
        if (onlineListener === listener) onlineListener = null;
      };
    },
    schedule: (callback, delay) => {
      if (options.scheduleThrows) throw new Error('timers unavailable');
      return scheduler.schedule(callback, delay);
    },
    cancelSchedule: scheduler.cancel,
  });
  return {
    client,
    storage: state,
    scheduler,
    fetchSpy,
    uuidCalls,
    get onlineListener() {
      return onlineListener;
    },
    get onlineCleanupCalls() {
      return onlineCleanupCalls;
    },
    setNow(value: number): void {
      now = value;
    },
    setOnline(value: boolean): void {
      online = value;
    },
    goOnline(): void {
      online = true;
      onlineListener?.();
    },
    goOffline(): void {
      online = false;
    },
  };
}

async function waitFor(predicate: () => boolean, attempts = 40): Promise<void> {
  for (let index = 0; index < attempts; index += 1) {
    if (predicate()) return;
    await tick();
  }
  assert.ok(predicate(), 'condition was not met');
}

test('analytics config fails closed for dev, preview, local, HTTP and malformed values', () => {
  assert.deepEqual(resolveAnalyticsConfig(VALID_ENV, VALID_LOCATION, true), ENABLED_CONFIG);
  assert.equal(ANALYTICS_EVENTS_PATH, '/v1/events');

  const rejected: Array<
    [RawAnalyticsEnv | null | undefined, AnalyticsLocation | null | undefined, boolean, string]
  > = [
    [VALID_ENV, VALID_LOCATION, false, 'not a production build'],
    [null, VALID_LOCATION, true, 'missing env'],
    [{ ...VALID_ENV, VITE_ANALYTICS_ENABLED: 'false' }, VALID_LOCATION, true, 'flag false'],
    [{ ...VALID_ENV, VITE_ANALYTICS_ENABLED: 'yes' }, VALID_LOCATION, true, 'flag garbage'],
    [{ ...VALID_ENV, VITE_ANALYTICS_ENABLED: undefined }, VALID_LOCATION, true, 'missing flag'],
    [VALID_ENV, null, true, 'missing location'],
    [VALID_ENV, { ...VALID_LOCATION, protocol: 'http:' }, true, 'insecure page'],
    [VALID_ENV, { ...VALID_LOCATION, hostname: 'preview.vercel.app' }, true, 'preview host'],
    [VALID_ENV, { ...VALID_LOCATION, hostname: 'localhost' }, true, 'localhost page'],
    [VALID_ENV, { ...VALID_LOCATION, hostname: '127.0.0.1' }, true, 'IP page'],
    [VALID_ENV, { ...VALID_LOCATION, port: '8443' }, true, 'non-default port'],
    [VALID_ENV, { ...VALID_LOCATION, port: '443' }, true, 'explicit port'],
    [
      { ...VALID_ENV, VITE_ANALYTICS_PRODUCTION_HOST: 'localhost' },
      VALID_LOCATION,
      true,
      'localhost host',
    ],
    [
      { ...VALID_ENV, VITE_ANALYTICS_PRODUCTION_HOST: '127.0.0.1' },
      VALID_LOCATION,
      true,
      'IPv4 host',
    ],
    [
      { ...VALID_ENV, VITE_ANALYTICS_PRODUCTION_HOST: '[::1]' },
      VALID_LOCATION,
      true,
      'IPv6 host',
    ],
    [
      { ...VALID_ENV, VITE_ANALYTICS_PRODUCTION_HOST: 'postlab.local' },
      VALID_LOCATION,
      true,
      '.local host',
    ],
    [
      { ...VALID_ENV, VITE_ANALYTICS_PRODUCTION_HOST: 'postlab.localhost' },
      VALID_LOCATION,
      true,
      '.localhost host',
    ],
    [
      {
        ...VALID_ENV,
        VITE_ANALYTICS_PRODUCTION_HOST: 'https://post-lab-amber.vercel.app',
      },
      VALID_LOCATION,
      true,
      'host with scheme',
    ],
    [
      {
        ...VALID_ENV,
        VITE_ANALYTICS_PRODUCTION_HOST: 'post-lab-amber.vercel.app:443',
      },
      VALID_LOCATION,
      true,
      'host with port',
    ],
    [
      { ...VALID_ENV, VITE_ANALYTICS_PRODUCTION_HOST: '' },
      VALID_LOCATION,
      true,
      'empty host',
    ],
    [{ ...VALID_ENV, VITE_ANALYTICS_ENDPOINT: undefined }, VALID_LOCATION, true, 'missing endpoint'],
    [{ ...VALID_ENV, VITE_ANALYTICS_ENDPOINT: '' }, VALID_LOCATION, true, 'empty endpoint'],
    [
      { ...VALID_ENV, VITE_ANALYTICS_ENDPOINT: 'http://analytics.postlab.example/v1/events' },
      VALID_LOCATION,
      true,
      'HTTP endpoint',
    ],
    [
      { ...VALID_ENV, VITE_ANALYTICS_ENDPOINT: 'https://localhost/v1/events' },
      VALID_LOCATION,
      true,
      'localhost endpoint',
    ],
    [
      { ...VALID_ENV, VITE_ANALYTICS_ENDPOINT: 'https://127.0.0.1/v1/events' },
      VALID_LOCATION,
      true,
      'IP endpoint',
    ],
    [
      {
        ...VALID_ENV,
        VITE_ANALYTICS_ENDPOINT: 'https://analytics.postlab.example/v1/events/',
      },
      VALID_LOCATION,
      true,
      'trailing slash',
    ],
    [
      { ...VALID_ENV, VITE_ANALYTICS_ENDPOINT: 'https://analytics.postlab.example/v1/other' },
      VALID_LOCATION,
      true,
      'wrong path',
    ],
    [
      {
        ...VALID_ENV,
        VITE_ANALYTICS_ENDPOINT: 'https://analytics.postlab.example/v1/events?debug=1',
      },
      VALID_LOCATION,
      true,
      'query string',
    ],
    [
      {
        ...VALID_ENV,
        VITE_ANALYTICS_ENDPOINT: 'https://analytics.postlab.example/v1/events#fragment',
      },
      VALID_LOCATION,
      true,
      'hash',
    ],
    [
      {
        ...VALID_ENV,
        VITE_ANALYTICS_ENDPOINT: 'https://user:pass@analytics.postlab.example/v1/events',
      },
      VALID_LOCATION,
      true,
      'credentials',
    ],
    [
      {
        ...VALID_ENV,
        VITE_ANALYTICS_ENDPOINT: 'https://analytics.postlab.example:8443/v1/events',
      },
      VALID_LOCATION,
      true,
      'endpoint port',
    ],
  ];

  for (const [env, location, isProd, label] of rejected) {
    const resolved = resolveAnalyticsConfig(env, location, isProd);
    assert.equal(resolved.enabled, false, label);
    assert.equal(resolved.endpoint, '', label);
    assert.equal(resolved.productionHost, '', label);
  }

  assert.deepEqual(
    resolveAnalyticsConfig(
      {
        VITE_ANALYTICS_ENABLED: ' True ',
        VITE_ANALYTICS_ENDPOINT: '  https://analytics.postlab.example/v1/events  ',
        VITE_ANALYTICS_PRODUCTION_HOST: '  POST-LAB-AMBER.VERCEL.APP  ',
      },
      VALID_LOCATION,
      true,
    ),
    ENABLED_CONFIG,
  );

  const browserConfig = getBrowserAnalyticsConfig();
  assert.equal(browserConfig.enabled, false);
  assert.equal(browserConfig.endpoint, '');
});

test('disabled client is inert and makes zero storage, network, timer or randomness calls', () => {
  let calls = 0;
  const forbidden = (): never => {
    calls += 1;
    throw new Error('disabled analytics touched an injected dependency');
  };
  const client = createAnalyticsClient(
    { enabled: false, endpoint: '', productionHost: '' },
    {
      storage: { getItem: forbidden, setItem: forbidden, removeItem: forbidden },
      fetch: forbidden as never,
      randomUUID: forbidden as never,
      now: forbidden as never,
      isOnline: forbidden as never,
      addOnlineListener: forbidden as never,
      schedule: forbidden as never,
      cancelSchedule: forbidden as never,
    },
  );
  assert.equal(client.enabled, false);
  assert.equal(client.getConsent(), 'unknown');
  let listenerCalls = 0;
  const unsubscribe = client.subscribe(() => {
    listenerCalls += 1;
  });
  client.allow();
  client.recordVisit();
  client.trackExport('png');
  client.trackExport('svg');
  client.flush();
  client.decline();
  unsubscribe();
  client.dispose();
  assert.equal(calls, 0);
  assert.equal(listenerCalls, 0);
});

test('unknown or denied consent creates no visitor ID, stores nothing new and sends nothing', async () => {
  const initialSets: Array<Record<string, string>> = [
    {},
    { [ANALYTICS_CONSENT_KEY]: 'denied' },
    {
      [ANALYTICS_CONSENT_KEY]: 'denied',
      [ANALYTICS_VISITOR_KEY]: visitorRecord(uuid(50), NOW),
    },
    { [ANALYTICS_VISITOR_KEY]: visitorRecord(uuid(50), NOW) },
  ];
  for (const initial of initialSets) {
    const harness = createHarness({ initialStorage: initial });
    assert.equal(harness.client.getConsent() === 'unknown' || harness.client.getConsent() === 'denied', true);
    assert.equal(harness.storage.values.has(ANALYTICS_VISITOR_KEY), false);
    const visitorCalls = harness.storage.calls.filter(
      (call) =>
        call.key === ANALYTICS_VISITOR_KEY && (call.op === 'get' || call.op === 'set'),
    );
    assert.deepEqual(visitorCalls, []);
    assert.equal(harness.uuidCalls.length, 0);

    harness.client.recordVisit();
    harness.client.trackExport('png');
    harness.client.trackExport('svg');
    harness.client.flush();
    await tick();
    assert.equal(harness.fetchSpy.calls.length, 0);
    assert.equal(harness.uuidCalls.length, 0);
    assert.equal(harness.storage.values.has(ANALYTICS_VISITOR_KEY), false);
    assert.equal(harness.scheduler.tasks.length, 0);
  }
});

test('allow persists consent, generates a visitor after consent and sends one exact visit event', async () => {
  const harness = createHarness();
  let notifications = 0;
  const unsubscribe = harness.client.subscribe(() => {
    notifications += 1;
  });

  harness.client.allow();
  assert.equal(harness.client.getConsent(), 'granted');
  assert.equal(notifications, 1);
  assert.equal(harness.storage.values.get(ANALYTICS_CONSENT_KEY), 'granted');
  assert.equal(harness.uuidCalls.length, 2);
  assert.deepEqual(readStoredVisitor(harness.storage.values), {
    id: uuid(1),
    lastUsedAt: NOW,
  });
  const consentSet = harness.storage.calls.findIndex(
    (call) => call.op === 'set' && call.key === ANALYTICS_CONSENT_KEY,
  );
  const visitorSet = harness.storage.calls.findIndex(
    (call) => call.op === 'set' && call.key === ANALYTICS_VISITOR_KEY,
  );
  assert.ok(consentSet >= 0 && visitorSet > consentSet, 'consent must be saved before the ID');

  assert.equal(harness.fetchSpy.calls.length, 1);
  const call = harness.fetchSpy.calls[0];
  assert.equal(call.url, ENABLED_CONFIG.endpoint);
  assert.deepEqual(call.body, {
    event: 'visit',
    eventId: uuid(2),
    visitorId: uuid(1),
  });
  assert.deepEqual(Object.keys(call.body), ['event', 'eventId', 'visitorId']);
  assert.equal(call.init.method, 'POST');
  assert.deepEqual(call.init.headers, { 'Content-Type': 'application/json' });
  assert.equal(call.init.credentials, 'omit');
  assert.equal(call.init.referrerPolicy, 'no-referrer');
  assert.equal(call.init.cache, 'no-store');
  assert.equal(call.init.keepalive, true);
  assert.ok(call.init.signal instanceof AbortSignal);
  assert.equal((call.init.signal as AbortSignal).aborted, false);
  assert.ok(new TextEncoder().encode(String(call.init.body)).byteLength <= 1024);
  assert.deepEqual(Object.keys(JSON.parse(String(call.init.body))), [
    'event',
    'eventId',
    'visitorId',
  ]);

  await tick();
  assert.equal(harness.scheduler.tasks.length, 0);

  harness.client.recordVisit();
  harness.client.allow();
  await tick();
  assert.equal(harness.fetchSpy.calls.length, 1, 'visit is sent once per page load');
  assert.equal(harness.uuidCalls.length, 2);
  assert.equal(notifications, 2);
  unsubscribe();
  harness.client.allow();
  assert.equal(notifications, 2, 'unsubscribe stops notifications');
  harness.client.dispose();
});

test('existing granted consent reuses the stored visitor and exports send exact payloads', async () => {
  const harness = createHarness({
    initialStorage: {
      ...GRANTED,
      [ANALYTICS_VISITOR_KEY]: visitorRecord(uuid(50), NOW - 1000),
    },
  });
  assert.equal(harness.client.getConsent(), 'granted');
  assert.equal(harness.fetchSpy.calls.length, 0, 'no request merely from constructing the client');

  harness.client.recordVisit();
  assert.deepEqual(harness.uuidCalls, [uuid(1)], 'only the event ID is new');
  assert.deepEqual(readStoredVisitor(harness.storage.values), {
    id: uuid(50),
    lastUsedAt: NOW,
  });
  await tick();

  harness.client.recordVisit();
  harness.client.trackExport('png');
  harness.client.trackExport('svg');
  await waitFor(() => harness.fetchSpy.calls.length === 3);

  assert.deepEqual(
    harness.fetchSpy.calls.map((call) => call.body),
    [
      { event: 'visit', eventId: uuid(1), visitorId: uuid(50) },
      { event: 'export_png', eventId: uuid(2), visitorId: uuid(50) },
      { event: 'export_svg', eventId: uuid(3), visitorId: uuid(50) },
    ],
  );
  for (const call of harness.fetchSpy.calls) {
    assert.deepEqual(Object.keys(call.body), ['event', 'eventId', 'visitorId']);
    assert.equal(call.url, ENABLED_CONFIG.endpoint);
    assert.equal(call.init.credentials, 'omit');
  }
  assert.equal(harness.uuidCalls.length, 3);
  assert.equal(harness.scheduler.tasks.length, 0);
  harness.client.dispose();
});

test('opt-out clears the visitor, queued events and in-flight request; re-allow starts fresh', async () => {
  const harness = createHarness();
  harness.client.allow();
  await tick();
  assert.equal(harness.fetchSpy.calls.length, 1);

  let release: ((response: Response) => void) | null = null;
  harness.fetchSpy.setHandler(
    () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
  );
  harness.client.trackExport('png');
  harness.client.trackExport('svg');
  assert.equal(harness.fetchSpy.calls.length, 2);
  const inFlight = harness.fetchSpy.calls[1];
  assert.equal((inFlight.init.signal as AbortSignal).aborted, false);

  harness.client.decline();
  assert.equal(harness.client.getConsent(), 'denied');
  assert.equal(harness.storage.values.get(ANALYTICS_CONSENT_KEY), 'denied');
  assert.equal(harness.storage.values.has(ANALYTICS_VISITOR_KEY), false);
  assert.equal((inFlight.init.signal as AbortSignal).aborted, true);
  assert.equal(harness.fetchSpy.calls.length, 2, 'queued SVG is never sent');
  assert.equal(harness.onlineListener !== null, true);

  (release as ((response: Response) => void) | null)?.(new Response(null, { status: 202 }));
  await tick();
  assert.equal(harness.fetchSpy.calls.length, 2, 'late response from aborted request is ignored');
  assert.equal(harness.scheduler.tasks.length, 0);

  harness.client.trackExport('svg');
  harness.client.recordVisit();
  harness.client.flush();
  harness.goOnline();
  await tick();
  assert.equal(harness.fetchSpy.calls.length, 2);
  assert.equal(harness.storage.values.has(ANALYTICS_VISITOR_KEY), false);

  harness.fetchSpy.setHandler(() => new Response(null, { status: 202 }));
  harness.client.allow();
  assert.equal(harness.storage.values.has(ANALYTICS_CONSENT_KEY), true);
  const newId = readStoredVisitor(harness.storage.values)?.id;
  assert.notEqual(newId, uuid(1));
  assert.equal(harness.fetchSpy.calls.length, 3);
  assert.deepEqual(harness.fetchSpy.calls[2].body, {
    event: 'visit',
    eventId: uuid(6),
    visitorId: newId,
  });
  const sentIds = harness.fetchSpy.calls.map((call) => call.body.eventId);
  assert.equal(sentIds.includes(uuid(4)), false, 'opted-out queued event was discarded');
  await tick();
  harness.client.dispose();
});

test('stored visitor IDs are reused within 90 days and rotated when expired or invalid', async () => {
  const reused = createHarness({
    initialStorage: {
      ...GRANTED,
      [ANALYTICS_VISITOR_KEY]: visitorRecord(
        uuid(50),
        NOW - (ANALYTICS_VISITOR_TTL_MS - 1),
      ),
    },
  });
  reused.client.recordVisit();
  assert.deepEqual(reused.uuidCalls, [uuid(1)]);
  assert.equal(reused.fetchSpy.calls[0].body.visitorId, uuid(50));
  assert.deepEqual(readStoredVisitor(reused.storage.values), {
    id: uuid(50),
    lastUsedAt: NOW,
  });
  await tick();

  const invalidRecords: Array<string | undefined> = [
    undefined,
    'not json',
    '[]',
    JSON.stringify({ id: 'not-a-uuid', lastUsedAt: NOW - 1 }),
    JSON.stringify({ id: uuid(50), lastUsedAt: NOW - ANALYTICS_VISITOR_TTL_MS }),
    JSON.stringify({ id: uuid(50), lastUsedAt: NOW - ANALYTICS_VISITOR_TTL_MS - 1 }),
    JSON.stringify({ id: uuid(50), lastUsedAt: NOW + 1 }),
    JSON.stringify({ id: uuid(50), lastUsedAt: 'yesterday' }),
    JSON.stringify({ id: uuid(50) }),
  ];

  for (const raw of invalidRecords) {
    const initial: Record<string, string> = { ...GRANTED };
    if (raw !== undefined) initial[ANALYTICS_VISITOR_KEY] = raw;
    const harness = createHarness({ initialStorage: initial });
    harness.client.recordVisit();
    assert.deepEqual(harness.uuidCalls, [uuid(1), uuid(2)], String(raw));
    assert.equal(harness.fetchSpy.calls.length, 1);
    assert.deepEqual(harness.fetchSpy.calls[0].body, {
      event: 'visit',
      eventId: uuid(2),
      visitorId: uuid(1),
    });
    assert.deepEqual(readStoredVisitor(harness.storage.values), {
      id: uuid(1),
      lastUsedAt: NOW,
    });
    await tick();
    harness.client.dispose();
  }
});

test('server and network failures retry the same event ID with bounded backoff', async () => {
  const harness = createHarness({
    initialStorage: {
      ...GRANTED,
      [ANALYTICS_VISITOR_KEY]: visitorRecord(uuid(50), NOW),
    },
  });
  let attempt = 0;
  harness.fetchSpy.setHandler(() => {
    attempt += 1;
    if (attempt === 1) return new Response(null, { status: 503 });
    if (attempt === 2) return Promise.reject(new Error('network down'));
    return new Response(null, { status: 202 });
  });

  harness.client.recordVisit();
  await tick();
  assert.equal(harness.fetchSpy.calls.length, 1);
  assert.equal(harness.scheduler.tasks.length, 1);
  assert.equal(harness.scheduler.tasks[0].delay, ANALYTICS_RETRY_DELAYS_MS[0]);
  assert.equal(harness.scheduler.tasks[0].cancelled, false);

  harness.scheduler.runNext();
  await tick();
  assert.equal(harness.fetchSpy.calls.length, 2);
  assert.equal(harness.scheduler.tasks.length, 2);
  assert.equal(harness.scheduler.tasks[1].delay, ANALYTICS_RETRY_DELAYS_MS[1]);

  harness.scheduler.runNext();
  await tick();
  assert.equal(harness.fetchSpy.calls.length, 3);
  assert.equal(harness.scheduler.tasks.length, 2, 'success stops retrying');

  assert.deepEqual(
    harness.fetchSpy.calls.map((call) => call.body),
    Array.from({ length: 3 }, () => ({
      event: 'visit',
      eventId: uuid(1),
      visitorId: uuid(50),
    })),
  );
  assert.equal(ANALYTICS_MAX_ATTEMPTS, 3);
  harness.client.dispose();
});

test('retries stop after the maximum attempt and later queued events still send', async () => {
  const harness = createHarness({
    initialStorage: {
      ...GRANTED,
      [ANALYTICS_VISITOR_KEY]: visitorRecord(uuid(50), NOW),
    },
  });
  harness.fetchSpy.setHandler((_url, init) => {
    const body = JSON.parse(String(init.body)) as { event: string };
    return new Response(null, { status: body.event === 'visit' ? 503 : 202 });
  });

  harness.client.recordVisit();
  harness.client.trackExport('png');
  await tick();
  assert.equal(harness.fetchSpy.calls.length, 1);
  harness.scheduler.runNext();
  await tick();
  assert.equal(harness.fetchSpy.calls.length, 2);
  harness.scheduler.runNext();
  await waitFor(() => harness.fetchSpy.calls.length === 4);

  const bodies = harness.fetchSpy.calls.map((call) => call.body);
  assert.deepEqual(bodies.slice(0, 3), [
    { event: 'visit', eventId: uuid(1), visitorId: uuid(50) },
    { event: 'visit', eventId: uuid(1), visitorId: uuid(50) },
    { event: 'visit', eventId: uuid(1), visitorId: uuid(50) },
  ]);
  assert.deepEqual(bodies[3], {
    event: 'export_png',
    eventId: uuid(2),
    visitorId: uuid(50),
  });
  assert.equal(harness.scheduler.tasks.length, 2);
  harness.client.dispose();
});

test('4xx and 429 responses are dropped without retrying while later events continue', async () => {
  const harness = createHarness({
    initialStorage: {
      ...GRANTED,
      [ANALYTICS_VISITOR_KEY]: visitorRecord(uuid(50), NOW),
    },
  });
  harness.fetchSpy.setHandler((_url, init) => {
    const body = JSON.parse(String(init.body)) as { event: string };
    if (body.event === 'visit') return new Response(null, { status: 400 });
    if (body.event === 'export_png') return new Response(null, { status: 429 });
    return new Response(null, { status: 204 });
  });

  harness.client.recordVisit();
  harness.client.trackExport('png');
  harness.client.trackExport('svg');
  await waitFor(() => harness.fetchSpy.calls.length === 3);
  await tick();
  assert.deepEqual(
    harness.fetchSpy.calls.map((call) => call.body),
    [
      { event: 'visit', eventId: uuid(1), visitorId: uuid(50) },
      { event: 'export_png', eventId: uuid(2), visitorId: uuid(50) },
      { event: 'export_svg', eventId: uuid(3), visitorId: uuid(50) },
    ],
  );
  assert.equal(harness.scheduler.tasks.length, 0);
  harness.client.dispose();
});

test('offline events wait for the online event and the queue keeps at most 20 newest events', async () => {
  const harness = createHarness({
    online: false,
    initialStorage: {
      ...GRANTED,
      [ANALYTICS_VISITOR_KEY]: visitorRecord(uuid(50), NOW),
    },
  });
  assert.equal(harness.onlineListener !== null, true);
  harness.client.recordVisit();
  for (let index = 0; index < 25; index += 1) harness.client.trackExport('png');
  await tick();
  assert.equal(harness.fetchSpy.calls.length, 0);
  assert.equal(harness.scheduler.tasks.length, 0);
  assert.equal(harness.uuidCalls.length, 26);

  harness.goOnline();
  await waitFor(() => harness.fetchSpy.calls.length === ANALYTICS_MAX_QUEUE);
  assert.equal(harness.fetchSpy.calls.length, 20);
  const bodies = harness.fetchSpy.calls.map((call) => call.body);
  assert.deepEqual(
    bodies.map((body) => body.eventId),
    Array.from({ length: 20 }, (_, index) => uuid(index + 7)),
  );
  assert.equal(bodies.every((body) => body.event === 'export_png'), true);
  assert.equal(bodies.every((body) => body.visitorId === uuid(50)), true);
  await tick();
  assert.equal(harness.scheduler.tasks.length, 0);
  harness.client.dispose();
});

test('online flush cancels a pending retry and retries immediately with the same event ID', async () => {
  const harness = createHarness({
    initialStorage: {
      ...GRANTED,
      [ANALYTICS_VISITOR_KEY]: visitorRecord(uuid(50), NOW),
    },
  });
  let attempt = 0;
  harness.fetchSpy.setHandler(() => {
    attempt += 1;
    if (attempt === 1) return Promise.reject(new Error('offline'));
    return new Response(null, { status: 202 });
  });

  harness.client.recordVisit();
  await tick();
  assert.equal(harness.fetchSpy.calls.length, 1);
  assert.equal(harness.scheduler.tasks.length, 1);
  const task = harness.scheduler.tasks[0];

  harness.goOnline();
  assert.equal(task.cancelled, true);
  assert.equal(harness.fetchSpy.calls.length, 2);
  await tick();
  assert.equal(harness.scheduler.tasks.length, 1);
  assert.deepEqual(harness.fetchSpy.calls[1].body, {
    event: 'visit',
    eventId: uuid(1),
    visitorId: uuid(50),
  });
  harness.client.dispose();
});

test('dispose aborts in-flight work, cancels retries and removes the online listener', async () => {
  const harness = createHarness({
    initialStorage: {
      ...GRANTED,
      [ANALYTICS_VISITOR_KEY]: visitorRecord(uuid(50), NOW),
    },
  });
  let release: ((response: Response) => void) | null = null;
  harness.fetchSpy.setHandler(
    () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
  );
  harness.client.recordVisit();
  await tick();
  const signal = harness.fetchSpy.calls[0].init.signal as AbortSignal;
  assert.equal(signal.aborted, false);

  harness.client.dispose();
  assert.equal(signal.aborted, true);
  assert.equal(harness.onlineCleanupCalls, 1);
  assert.equal(harness.onlineListener, null);
  (release as ((response: Response) => void) | null)?.(new Response(null, { status: 202 }));
  await tick();
  harness.client.trackExport('png');
  harness.client.flush();
  await tick();
  assert.equal(harness.fetchSpy.calls.length, 1);
  assert.equal(harness.scheduler.tasks.length, 0);
});

test('storage denials and quota errors never block consent, events or a new ID after opt-out', async () => {
  const blocked = createHarness({ storageFailures: { failGet: true, failSet: true } });
  assert.equal(blocked.client.getConsent(), 'unknown');
  assert.doesNotThrow(() => blocked.client.allow());
  assert.equal(blocked.client.getConsent(), 'granted');
  assert.equal(blocked.fetchSpy.calls.length, 1);
  assert.deepEqual(blocked.fetchSpy.calls[0].body, {
    event: 'visit',
    eventId: uuid(2),
    visitorId: uuid(1),
  });
  assert.equal(blocked.storage.values.size, 0);
  await tick();

  blocked.client.trackExport('png');
  assert.equal(blocked.fetchSpy.calls.length, 2);
  assert.deepEqual(blocked.fetchSpy.calls[1].body, {
    event: 'export_png',
    eventId: uuid(3),
    visitorId: uuid(1),
  });
  assert.deepEqual(blocked.uuidCalls, [uuid(1), uuid(2), uuid(3)]);
  await tick();
  blocked.client.dispose();

  const stale = createHarness();
  stale.client.allow();
  await tick();
  assert.deepEqual(readStoredVisitor(stale.storage.values), {
    id: uuid(1),
    lastUsedAt: NOW,
  });
  stale.storage.failRemove = true;
  assert.doesNotThrow(() => stale.client.decline());
  assert.equal(stale.client.getConsent(), 'denied');
  assert.deepEqual(readStoredVisitor(stale.storage.values), {
    id: uuid(1),
    lastUsedAt: NOW,
  });
  assert.doesNotThrow(() => stale.client.allow());
  assert.equal(stale.fetchSpy.calls.length, 2);
  assert.deepEqual(stale.fetchSpy.calls[1].body, {
    event: 'visit',
    eventId: uuid(4),
    visitorId: uuid(3),
  });
  assert.deepEqual(readStoredVisitor(stale.storage.values), {
    id: uuid(3),
    lastUsedAt: NOW,
  });
  await tick();
  stale.client.dispose();
});

test('randomness failures and throwing listeners never escape analytics methods', async () => {
  const { storage, state } = createMemoryStorage();
  const fetchSpy = createFetchSpy();
  const client = createAnalyticsClient(ENABLED_CONFIG, {
    storage,
    fetch: fetchSpy.fetch,
    randomUUID: () => {
      throw new Error('no entropy');
    },
  });
  let throwing = 0;
  let healthy = 0;
  client.subscribe(() => {
    throwing += 1;
    throw new Error('listener failure');
  });
  client.subscribe(() => {
    healthy += 1;
  });

  assert.doesNotThrow(() => client.allow());
  assert.equal(throwing, 1);
  assert.equal(healthy, 1);
  assert.equal(client.getConsent(), 'granted');
  assert.equal(state.values.get(ANALYTICS_CONSENT_KEY), 'granted');
  assert.equal(state.values.has(ANALYTICS_VISITOR_KEY), false);
  assert.equal(fetchSpy.calls.length, 0);

  assert.doesNotThrow(() => client.trackExport('png'));
  assert.doesNotThrow(() => client.trackExport('svg'));
  assert.doesNotThrow(() => client.recordVisit());
  assert.doesNotThrow(() => client.flush());
  assert.equal(fetchSpy.calls.length, 0);
  await tick();

  assert.doesNotThrow(() => client.decline());
  assert.equal(healthy, 2);
  assert.equal(state.values.get(ANALYTICS_CONSENT_KEY), 'denied');
  client.dispose();
});

test('a failing retry scheduler drops the retry instead of spinning', async () => {
  const harness = createHarness({
    scheduleThrows: true,
    initialStorage: {
      ...GRANTED,
      [ANALYTICS_VISITOR_KEY]: visitorRecord(uuid(50), NOW),
    },
    handler: () => new Response(null, { status: 503 }),
  });
  harness.client.recordVisit();
  await tick();
  await tick();
  assert.equal(harness.fetchSpy.calls.length, 1);
  assert.equal(harness.scheduler.tasks.length, 0);
  harness.client.dispose();
});