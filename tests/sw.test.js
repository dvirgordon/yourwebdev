/**
 * Unit tests for the service worker (sw.js).
 *
 * sw.js references service-worker globals (self, caches, fetch, clients) at
 * load time, so we install lightweight fakes on the global scope before the
 * module is required. Each test re-requires the module through a fresh
 * jest.isolateModules call so module-level listeners are registered against
 * the current fakes.
 */

function createMockCache() {
  const store = new Map();
  return {
    store,
    put: jest.fn(async (request, response) => {
      store.set(keyOf(request), response);
    }),
    match: jest.fn(async (request) => store.get(keyOf(request))),
    add: jest.fn(async () => undefined),
    addAll: jest.fn(async () => undefined),
    keys: jest.fn(async () => Array.from(store.keys()).map((url) => ({ url }))),
  };
}

function keyOf(request) {
  if (typeof request === 'string') return request;
  if (request && request.url) return request.url;
  return String(request);
}

function createMockCaches() {
  const caches = new Map();
  const api = {
    _caches: caches,
    open: jest.fn(async (name) => {
      if (!caches.has(name)) caches.set(name, createMockCache());
      return caches.get(name);
    }),
    match: jest.fn(async (request) => {
      for (const cache of caches.values()) {
        const hit = await cache.match(request);
        if (hit) return hit;
      }
      return undefined;
    }),
    keys: jest.fn(async () => Array.from(caches.keys())),
    delete: jest.fn(async (name) => caches.delete(name)),
  };
  return api;
}

function loadSw() {
  let mod;
  jest.isolateModules(() => {
    mod = require('../sw.js');
  });
  return mod;
}

let mockCaches;

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});

  mockCaches = createMockCaches();
  global.caches = mockCaches;
  global.self = {
    addEventListener: jest.fn(),
    skipWaiting: jest.fn(() => Promise.resolve()),
    clients: {
      claim: jest.fn(() => Promise.resolve()),
      matchAll: jest.fn(() => Promise.resolve([])),
    },
    registration: {
      showNotification: jest.fn(() => Promise.resolve()),
    },
  };
  global.fetch = jest.fn();
});

afterEach(() => {
  jest.restoreAllMocks();
  delete global.caches;
  delete global.self;
  delete global.fetch;
});

describe('module setup', () => {
  test('registers service worker lifecycle listeners on load', () => {
    loadSw();
    const events = global.self.addEventListener.mock.calls.map((c) => c[0]);
    expect(events).toEqual(
      expect.arrayContaining([
        'install',
        'activate',
        'fetch',
        'sync',
        'push',
        'notificationclick',
        'message',
        'periodicsync',
      ])
    );
  });

  test('exposes versioned cache names derived from CACHE_VERSION', () => {
    const sw = loadSw();
    expect(sw.STATIC_CACHE).toBe(`${sw.CACHE_VERSION}-static`);
    expect(sw.DYNAMIC_CACHE).toBe(`${sw.CACHE_VERSION}-dynamic`);
    expect(sw.RUNTIME_CACHE).toBe(`${sw.CACHE_VERSION}-runtime`);
    expect(sw.CORE_FILES).toContain('/index.html');
  });
});

describe('networkFirst', () => {
  test('returns and caches a successful network response', async () => {
    const sw = loadSw();
    const request = { url: 'https://example.com/page', destination: 'document' };
    const response = { ok: true, clone: jest.fn(() => ({ cloned: true })) };
    global.fetch.mockResolvedValue(response);

    const result = await sw.networkFirst(request, sw.STATIC_CACHE);

    expect(result).toBe(response);
    const cache = await mockCaches.open(sw.STATIC_CACHE);
    expect(cache.put).toHaveBeenCalledWith(request, { cloned: true });
  });

  test('does not cache a non-ok network response', async () => {
    const sw = loadSw();
    const request = { url: 'https://example.com/bad', destination: 'document' };
    global.fetch.mockResolvedValue({ ok: false, clone: jest.fn() });

    const result = await sw.networkFirst(request, sw.STATIC_CACHE);

    expect(result.ok).toBe(false);
    const cache = await mockCaches.open(sw.STATIC_CACHE);
    expect(cache.put).not.toHaveBeenCalled();
  });

  test('falls back to a cached response when the network fails', async () => {
    const sw = loadSw();
    const request = { url: 'https://example.com/page', destination: 'document' };
    const cached = { body: 'cached' };
    const cache = await mockCaches.open(sw.STATIC_CACHE);
    await cache.put(request, cached);
    global.fetch.mockRejectedValue(new Error('offline'));

    const result = await sw.networkFirst(request, sw.STATIC_CACHE);

    expect(result).toBe(cached);
  });

  test('serves offline.html for document requests with no cache hit', async () => {
    const sw = loadSw();
    const request = { url: 'https://example.com/missing', destination: 'document' };
    const offline = { body: 'offline page' };
    const cache = await mockCaches.open(sw.STATIC_CACHE);
    await cache.put('/offline.html', offline);
    global.fetch.mockRejectedValue(new Error('offline'));

    const result = await sw.networkFirst(request, sw.STATIC_CACHE);

    expect(result).toBe(offline);
  });

  test('returns a 503 Response for non-document requests with no cache hit', async () => {
    const sw = loadSw();
    const request = { url: 'https://example.com/data.json', destination: '' };
    // destination '' is treated as a document; use a non-document destination
    request.destination = 'manifest';
    global.fetch.mockRejectedValue(new Error('offline'));

    const result = await sw.networkFirst(request, sw.DYNAMIC_CACHE);

    expect(result).toBeInstanceOf(Response);
    expect(result.status).toBe(503);
  });
});

describe('cacheFirst', () => {
  test('returns a cached response without hitting the network', async () => {
    const sw = loadSw();
    const request = { url: 'https://example.com/app.js' };
    const cached = { body: 'cached script' };
    const cache = await mockCaches.open(sw.STATIC_CACHE);
    await cache.put(request, cached);

    const result = await sw.cacheFirst(request, sw.STATIC_CACHE);

    expect(result).toBe(cached);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('fetches and caches on a cache miss', async () => {
    const sw = loadSw();
    const request = { url: 'https://example.com/app.js' };
    const response = { ok: true, clone: jest.fn(() => ({ cloned: true })) };
    global.fetch.mockResolvedValue(response);

    const result = await sw.cacheFirst(request, sw.STATIC_CACHE);

    expect(result).toBe(response);
    const cache = await mockCaches.open(sw.STATIC_CACHE);
    expect(cache.put).toHaveBeenCalledWith(request, { cloned: true });
  });

  test('returns a 503 Response when both cache and network fail', async () => {
    const sw = loadSw();
    const request = { url: 'https://example.com/app.js' };
    global.fetch.mockRejectedValue(new Error('offline'));

    const result = await sw.cacheFirst(request, sw.STATIC_CACHE);

    expect(result).toBeInstanceOf(Response);
    expect(result.status).toBe(503);
  });
});

describe('runtimeCache', () => {
  test('returns cached entry when present', async () => {
    const sw = loadSw();
    const request = { url: 'https://example.com/runtime' };
    const cached = { body: 'runtime cached' };
    const cache = await mockCaches.open(sw.RUNTIME_CACHE);
    await cache.put(request, cached);

    const result = await sw.runtimeCache(request);

    expect(result).toBe(cached);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('fetches, caches, and returns on a miss', async () => {
    const sw = loadSw();
    const request = { url: 'https://example.com/runtime' };
    const response = { ok: true, clone: jest.fn(() => ({ cloned: true })) };
    global.fetch.mockResolvedValue(response);

    const result = await sw.runtimeCache(request);

    expect(result).toBe(response);
    const cache = await mockCaches.open(sw.RUNTIME_CACHE);
    expect(cache.put).toHaveBeenCalledWith(request, { cloned: true });
  });

  test('returns a 503 Response when the network fails on a miss', async () => {
    const sw = loadSw();
    const request = { url: 'https://example.com/runtime' };
    global.fetch.mockRejectedValue(new Error('offline'));

    const result = await sw.runtimeCache(request);

    expect(result).toBeInstanceOf(Response);
    expect(result.status).toBe(503);
  });
});

describe('cacheStaticAssets', () => {
  test('adds every static asset, tolerating individual failures', async () => {
    const sw = loadSw();
    const cache = await mockCaches.open(sw.STATIC_CACHE);
    cache.add.mockImplementation(async (asset) => {
      if (asset === sw.STATIC_ASSETS[0]) throw new Error('boom');
    });

    await sw.cacheStaticAssets();

    expect(cache.add).toHaveBeenCalledTimes(sw.STATIC_ASSETS.length);
  });
});

describe('cacheUrls', () => {
  test('caches only URLs whose fetch succeeds', async () => {
    const sw = loadSw();
    global.fetch.mockImplementation(async (url) => ({
      ok: url !== 'https://example.com/bad',
    }));

    await sw.cacheUrls(['https://example.com/good', 'https://example.com/bad']);

    const cache = await mockCaches.open(sw.DYNAMIC_CACHE);
    expect(cache.put).toHaveBeenCalledTimes(1);
    expect(cache.put).toHaveBeenCalledWith('https://example.com/good', expect.anything());
  });
});

describe('deleteCache', () => {
  test('delegates to caches.delete and returns its result', async () => {
    const sw = loadSw();
    await mockCaches.open('doomed-cache');

    const result = await sw.deleteCache('doomed-cache');

    expect(result).toBe(true);
    expect(mockCaches.delete).toHaveBeenCalledWith('doomed-cache');
  });

  test('returns false when caches.delete throws', async () => {
    const sw = loadSw();
    mockCaches.delete.mockRejectedValue(new Error('boom'));

    const result = await sw.deleteCache('anything');

    expect(result).toBe(false);
  });
});

describe('getCacheInfo', () => {
  test('summarises name, size, and urls for each cache', async () => {
    const sw = loadSw();
    const cache = await mockCaches.open('info-cache');
    await cache.put('https://example.com/a', {});
    await cache.put('https://example.com/b', {});

    const info = await sw.getCacheInfo();

    expect(info['info-cache']).toEqual({
      name: 'info-cache',
      size: 2,
      urls: ['https://example.com/a', 'https://example.com/b'],
    });
  });
});

describe('cleanupCache', () => {
  test('deletes caches that do not match the current version', async () => {
    const sw = loadSw();
    await mockCaches.open('old-cache');
    await mockCaches.open(`${sw.CACHE_VERSION}-static`);

    await sw.cleanupCache();

    expect(mockCaches.delete).toHaveBeenCalledWith('old-cache');
    expect(mockCaches.delete).not.toHaveBeenCalledWith(`${sw.CACHE_VERSION}-static`);
  });
});

describe('doBackgroundSync', () => {
  test('posts a BACKGROUND_SYNC message to every client', async () => {
    const sw = loadSw();
    const client = { postMessage: jest.fn() };
    global.self.clients.matchAll.mockResolvedValue([client]);

    await sw.doBackgroundSync();

    expect(client.postMessage).toHaveBeenCalledWith({
      type: 'BACKGROUND_SYNC',
      message: 'Background sync completed',
    });
  });
});

describe('updateCache', () => {
  test('refreshes core files that fetch successfully', async () => {
    const sw = loadSw();
    global.fetch.mockResolvedValue({ ok: true });

    await sw.updateCache();

    const cache = await mockCaches.open(sw.STATIC_CACHE);
    expect(cache.put).toHaveBeenCalledTimes(sw.CORE_FILES.length);
  });
});
