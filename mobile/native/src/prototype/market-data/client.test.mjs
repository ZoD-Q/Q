import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { getEventListeners } from 'node:events';
const resolver = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.endsWith('/market-data/client.ts') && specifier === './core') return next('./core.ts', context);
  return next(specifier, context);
} });
const { requestMarketReport, MARKET_TIMEOUT_MS, MARKET_RESPONSE_LIMIT_BYTES } = await import('./client.ts');
const { marketDirectReadAllowed, marketOfficialPage } = await import('./core.ts');
test.after(() => resolver.deregister());
const crypto = { kind: 'crypto', asset: 'BTC' };
const markets = { kind: 'news', topic: 'markets' };
const fed = { kind: 'news', topic: 'fed' };
const word = value => BigInt(value).toString(16).padStart(64, '0');
const coin = [
  { jsonrpc: '2.0', id: 1, result: '0x1' },
  { jsonrpc: '2.0', id: 2, result: `0x${word(8)}` },
  { jsonrpc: '2.0', id: 3, result: `0x${[1, 10000000000, 1793102340, 1793102340, 1].map(word).join('')}` },
];
const newsPayload = (topic = 'markets', records = []) => {
  const id = topic === 'fed' ? 'fed' : `gdelt_${topic}`;
  const source = topic === 'fed' ? 'https://www.federalreserve.gov/feeds/press_monetary.xml' : new URL('https://api.gdeltproject.org/api/v2/doc/doc?' + new URLSearchParams({ query: '("stock market" OR "bond market" OR inflation)', mode: 'artlist', format: 'json', maxrecords: '20', timespan: '24h', sort: 'datedesc' })).href;
  return { version: 1, topic, server_time: '2026-11-05T00:00:00Z', status: 'ready', records,
    sources: [{ id, name: topic === 'fed' ? 'Federal Reserve' : 'GDELT DOC 2.0', url: source, status: 'ready', last_checked_at: '2026-11-05T00:00:00Z', last_success_at: '2026-11-05T00:00:00Z', retry_at: '2026-11-05T00:15:00Z', error_code: null }] };
};
const payload = value => Response.json(value);
const fails = (action, code) => assert.rejects(action, error => error.code === code && error.message === code);
const withUrl = (response, url) => { Object.defineProperty(response, 'url', { value: url }); return response; };

test('browser fetch transport is invoked without the request-options receiver', async () => {
  let calls = 0;
  async function browserFetch(url, init) {
    // Window.fetch rejects an unrelated object as its receiver.
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
    calls++;
    assert.equal(init.credentials, 'omit');
    return withUrl(payload(newsPayload()), url);
  }
  const report = await requestMarketReport(markets, { transport: browserFetch });
  assert.equal(calls, 1);
  assert.deepEqual(report.records, []);
});

test('browser source restrictions stop SEC while every news topic uses Q cache', async () => {
  let calls = 0;
  for (const query of [{ kind: 'filings', company: 'AAPL' }]) {
    assert.equal(marketDirectReadAllowed(query, 'web'), false);
    assert.equal(marketDirectReadAllowed(query, 'ios'), true);
    assert.equal(marketDirectReadAllowed(query, 'android'), true);
    await fails(requestMarketReport(query, { platform: 'web', transport: async () => { calls++; return payload({}); } }), 'browser_unsupported');
  }
  assert.equal(calls, 0);
  assert.equal(marketOfficialPage(fed), 'https://www.federalreserve.gov/newsevents/pressreleases.htm');
  assert.match(marketOfficialPage({ kind: 'filings', company: 'AAPL' }), /^https:\/\/www\.sec\.gov\/edgar\/browse\/\?CIK=0000320193/);
  assert.equal(marketDirectReadAllowed(crypto, 'web'), true);
  assert.equal(marketDirectReadAllowed(markets, 'web'), true);
  const report = await requestMarketReport(markets, { platform: 'web', transport: async () => { calls++; return payload(newsPayload()); } });
  assert.equal(calls, 1);
  assert.deepEqual(report.records, []);
});

test('release crypto performs one anonymous read-only RPC batch without development opt-in', async () => {
  const proxies = { BTC: '0xF4030086522a5bEEa4988F8cA5B36dbC97BeE88c', ETH: '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419', SOL: '0x4ffC43a60e009B551865A93d232E33Fce9f01507' };
  for (const asset of Object.keys(proxies)) {
    let calls = 0;
    const result = await requestMarketReport({ kind: 'crypto', asset }, { transport: async (url, init) => {
      calls++;
      assert.equal(url, 'https://eth-mainnet.g.alchemy.com/public');
      assert.equal(init.method, 'POST'); assert.equal(init.credentials, 'omit'); assert.equal(init.redirect, 'error');
      assert.equal(init.cache, 'no-store'); assert.equal(init.referrerPolicy, 'no-referrer');
      assert.deepEqual(init.headers, { Accept: 'application/json', 'Content-Type': 'application/json' });
      const batch = JSON.parse(init.body);
      assert.deepEqual(batch, [
        { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] },
        { jsonrpc: '2.0', id: 2, method: 'eth_call', params: [{ to: proxies[asset], data: '0x313ce567' }, 'latest'] },
        { jsonrpc: '2.0', id: 3, method: 'eth_call', params: [{ to: proxies[asset], data: '0xfeaf968c' }, 'latest'] },
      ]);
      return withUrl(payload(coin), url);
    } });
    // roundId 1 has no probeable offsets, so the trajectory step is skipped entirely.
    assert.equal(calls, 1); assert.equal(result.records[0].priceUsd, 100); assert.equal(result.records[0].symbol, asset);
    assert.equal(result.records[0].samples.length, 1);
  }
});

const trajectoryLatest = 129127208515966887178n;
const trajectoryFirst = [
  { jsonrpc: '2.0', id: 1, result: '0x1' },
  { jsonrpc: '2.0', id: 2, result: `0x${word(8)}` },
  { jsonrpc: '2.0', id: 3, result: `0x${[trajectoryLatest, 10050000000n, 1793102340n, 1793102340n, trajectoryLatest].map(word).join('')}` },
];

test('crypto trajectory issues exactly one second read-only batch and attaches absent-round tolerance', async () => {
  const bodies = [];
  const result = await requestMarketReport(crypto, { transport: async (url, init) => {
    bodies.push(JSON.parse(init.body));
    if (bodies.length === 1) return withUrl(payload(trajectoryFirst), url);
    // Every probe comes back as a JSON-RPC error (absent round): the report keeps the latest round only.
    const probes = bodies[1].map(probe => ({ jsonrpc: '2.0', id: probe.id, error: { code: -32000, message: 'round not found' } }));
    return withUrl(payload(probes), url);
  } });
  assert.equal(bodies.length, 2);
  const probes = bodies[1];
  assert.equal(probes.length, 12);
  const offsets = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 64, 256];
  for (let index = 0; index < probes.length; index++) {
    assert.equal(probes[index].method, 'eth_call');
    assert.equal(probes[index].params[0].to, '0xF4030086522a5bEEa4988F8cA5B36dbC97BeE88c');
    assert.ok(probes[index].params[0].data.startsWith('0x9a6fc8f5'));
    assert.equal(BigInt(`0x${probes[index].params[0].data.slice(10)}`), trajectoryLatest - BigInt(offsets[index]));
  }
  assert.equal(result.records[0].samples.length, 1);
  assert.equal(result.records[0].priceUsd, 100.5);
  assert.ok(!result.limitations.includes('sampled_trajectory_partial'));
});

test('a failing trajectory step degrades to the plain latest-round report without retry', async () => {
  for (const failure of [new Response('PRIVATE_UPSTREAM', { status: 500 }), new Response('slow down', { status: 429, headers: { 'Retry-After': '120' } })]) {
    let calls = 0;
    const result = await requestMarketReport(crypto, { transport: async (url, init) => {
      calls++;
      if (calls === 1) return withUrl(payload(trajectoryFirst), url);
      return withUrl(new Response(failure.body, { status: failure.status, headers: { 'Retry-After': failure.headers.get('Retry-After') ?? '' } }), url);
    } });
    assert.equal(calls, 2);
    assert.equal(result.records[0].priceUsd, 100.5);
    assert.equal(result.records[0].samples.length, 1);
  }
});

test('user cancellation during the trajectory step still cancels and rejects', async () => {
  const external = new AbortController(); let calls = 0; let signal;
  const secondCall = new Promise(resolve => { globalThis.pendingSecond = resolve; });
  const pending = requestMarketReport(crypto, { signal: external.signal, transport: async (url, init) => {
    calls++; signal = init.signal;
    if (calls === 1) return withUrl(payload(trajectoryFirst), url);
    globalThis.pendingSecond();
    return new Promise(() => undefined);
  } });
  const rejected = fails(pending, 'cancelled');
  await secondCall;
  external.abort(); await rejected;
  assert.equal(calls, 2); assert.equal(signal.aborted, true);
  assert.equal(getEventListeners(external.signal, 'abort').length, 0);
});

test('RPC application errors and wrong network never become successful prices or retries', async () => {
  for (const data of [{ error: { code: -32000, message: 'PRIVATE_AUTH' } }, [{ jsonrpc: '2.0', id: 1, result: '0x2' }, ...coin.slice(1)],
    [coin[0], coin[1], { jsonrpc: '2.0', id: 3, error: { code: -32603, message: 'PRIVATE_INTERNAL' } }]]) {
    let calls = 0;
    await fails(requestMarketReport(crypto, { transport: async () => { calls++; return payload(data); } }), 'invalid_data');
    assert.equal(calls, 1);
  }
});

test('crypto read cancellation aborts the POST and never retries', async () => {
  const external = new AbortController(); let signal; let calls = 0;
  const pending = requestMarketReport(crypto, { signal: external.signal, transport: async (_url, init) => {
    calls++; signal = init.signal; return new Promise(() => undefined);
  } });
  const rejected = fails(pending, 'cancelled'); external.abort(); await rejected;
  assert.equal(signal.aborted, true); assert.equal(calls, 1);
  assert.equal(getEventListeners(external.signal, 'abort').length, 0);
});

test('transport receives exactly one anonymous GET with safe fixed URL and no account headers', async () => {
  let calls = 0;
  const report = await requestMarketReport(markets, { transport: async (url, init) => {
    calls++;
    assert.equal(new URL(url).origin, 'https://q.kaicloudpay.com');
    assert.equal(new URL(url).pathname, '/v1/market-data/news');
    assert.equal(new URL(url).searchParams.get('topic'), 'markets');
    assert.equal(init.method, 'GET'); assert.equal(init.credentials, 'omit'); assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store'); assert.equal(init.referrerPolicy, 'no-referrer');
    assert.deepEqual(init.headers, { Accept: 'application/json' }); assert.equal(init.body, undefined);
    assert.ok(init.signal instanceof AbortSignal);
    return withUrl(payload(newsPayload()), url);
  } });
  assert.equal(calls, 1); assert.deepEqual(report.records, []);
});

test('SEC adds only its public user agent and verifies the issuer response', async () => {
  const query = { kind: 'filings', company: 'MSFT' };
  const result = await requestMarketReport(query, { transport: async (url, init) => {
    assert.equal(url, 'https://data.sec.gov/submissions/CIK0000789019.json');
    assert.deepEqual(init.headers, { Accept: 'application/json', 'User-Agent': 'Q-Public-Research/0.1 (+https://q.kaicloudpay.com)' });
    return payload({ cik: 789019, tickers: ['MSFT'], name: 'Microsoft', filings: { recent: { accessionNumber: [], filingDate: [], reportDate: [], acceptanceDateTime: [], form: [], primaryDocument: [] } } });
  } });
  assert.equal(result.kind, 'filings');
});

test('Fed uses the same anonymous Q cache on Web and native without direct feed fallback', async () => {
  for (const platform of ['web', 'ios', 'android']) {
    let calls = 0;
    const result = await requestMarketReport(fed, { platform, transport: async (url, init) => {
      calls++;
      assert.equal(url, 'https://q.kaicloudpay.com/v1/market-data/news?topic=fed');
      assert.deepEqual(init.headers, { Accept: 'application/json' });
      return payload(newsPayload('fed'));
    } });
    assert.equal(calls, 1); assert.equal(result.records.length, 0);
  }
});
test('old news servers fail explicitly after one request and never call vendors', async () => {
  for (const status of [404, 501]) {
    let calls = 0;
    await fails(requestMarketReport(markets, { transport: async url => {
      calls++; assert.equal(new URL(url).hostname, 'q.kaicloudpay.com');
      return new Response('old server', { status });
    } }), 'news_service_unavailable');
    assert.equal(calls, 1);
  }
});

test('invalid selectors never reach transport, including arbitrary URL additions', async () => {
  let calls = 0;
  for (const query of [{ ...markets, url: 'https://evil.example/' }, { kind: 'crypto', asset: '__proto__' }, null]) {
    await fails(requestMarketReport(query, { transport: async () => { calls++; return payload(newsPayload()); } }), 'invalid_query');
  }
  assert.equal(calls, 0);
});

test('redirect flags, changed URLs and 3xx responses are rejected without a follow-up', async () => {
  for (const make of [
    () => new Response('', { status: 302, headers: { Location: 'https://evil.example/' } }),
    () => { const response = payload(newsPayload()); Object.defineProperty(response, 'redirected', { value: true }); return response; },
    () => withUrl(payload(newsPayload()), 'https://evil.example/'),
  ]) {
    let calls = 0;
    await fails(requestMarketReport(markets, { transport: async () => { calls++; return make(); } }), 'redirect');
    assert.equal(calls, 1);
  }
});

test('429 is safe and carries bounded Retry-After; there is no automatic retry', async () => {
  for (const [header, expected] of [['120', 120000], ['999999999', 86400000], ['private-error', null]]) {
    let calls = 0;
    await assert.rejects(requestMarketReport(markets, { transport: async () => { calls++; return new Response('SECRET_PROVIDER_BODY', { status: 429, headers: { 'Retry-After': header } }); } }), error => {
      assert.equal(error.code, 'rate_limited'); assert.equal(error.status, 429); assert.equal(error.retryAfterMs, expected);
      assert.doesNotMatch(error.message, /SECRET/); return true;
    });
    assert.equal(calls, 1);
  }
});

test('401/403/500 remain source HTTP failures without credential recovery', async () => {
  for (const status of [401, 403, 500]) {
    let calls = 0;
    await assert.rejects(requestMarketReport(markets, { transport: async () => { calls++; return new Response('PRIVATE_AUTH_PROMPT', { status }); } }), error => error.code === 'http' && error.status === status && !error.message.includes('PRIVATE'));
    assert.equal(calls, 1);
  }
});

test('pre-cancelled request never calls transport; in-flight cancellation rejects promptly', async () => {
  const before = new AbortController(); before.abort(); let calls = 0;
  await fails(requestMarketReport(markets, { signal: before.signal, transport: async () => { calls++; return payload(newsPayload()); } }), 'cancelled');
  assert.equal(calls, 0);
  const active = new AbortController(); let requestSignal;
  const pending = requestMarketReport(markets, { signal: active.signal, transport: async (_url, init) => { requestSignal = init.signal; return new Promise(() => undefined); } });
  const rejection = fails(pending, 'cancelled'); active.abort(); await rejection; assert.equal(requestSignal.aborted, true);
  assert.equal(getEventListeners(active.signal, 'abort').length, 0);
});

test('10 second timeout covers an unresponsive transport and aborts it', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  let signal; const external = new AbortController();
  const pending = requestMarketReport(markets, { signal: external.signal, transport: async (_url, init) => { signal = init.signal; return new Promise(() => undefined); } });
  const rejection = fails(pending, 'timeout');
  context.mock.timers.tick(MARKET_TIMEOUT_MS); await rejection;
  assert.equal(signal.aborted, true);
  assert.equal(getEventListeners(external.signal, 'abort').length, 0);
});

test('timeout and user cancellation also interrupt an open response body', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  let cancelled = 0;
  const body = new ReadableStream({ pull() {}, cancel() { cancelled++; } });
  const pending = requestMarketReport(markets, { transport: async () => new Response(body, { headers: { 'Content-Type': 'application/json' } }) });
  const rejection = fails(pending, 'timeout');
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  context.mock.timers.tick(MARKET_TIMEOUT_MS); await rejection;
  assert.equal(cancelled, 1);
});

test('user cancellation during body reading cancels the reader without displaying partial JSON', async () => {
  const external = new AbortController(); let cancelled = 0; let started;
  const reading = new Promise(resolve => { started = resolve; });
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('{"articles":')); }, pull() { started(); }, cancel() { cancelled++; } });
  const pending = requestMarketReport(markets, { signal: external.signal, transport: async () => new Response(stream, { headers: { 'Content-Type': 'application/json' } }) });
  const rejection = fails(pending, 'cancelled');
  await reading; external.abort(); await rejection;
  assert.equal(cancelled, 1);
  assert.equal(getEventListeners(external.signal, 'abort').length, 0);
});

test('a transport resolving after cancellation has its body cancelled and cannot return data', async () => {
  const external = new AbortController(); let finish; let cancelled = 0;
  const pending = requestMarketReport(markets, { signal: external.signal, transport: () => new Promise(resolve => { finish = resolve; }) });
  const rejection = fails(pending, 'cancelled'); external.abort(); await rejection;
  const stream = new ReadableStream({ cancel() { cancelled++; } });
  finish(new Response(stream, { headers: { 'Content-Type': 'application/json' } }));
  await Promise.resolve(); await Promise.resolve();
  assert.equal(cancelled, 1);
});

test('stream limits count bytes, reject oversized chunks and cancel without full-body helpers', async () => {
  for (const declared of [null, '1', String(MARKET_RESPONSE_LIMIT_BYTES + 1)]) {
    let cancelled = false; let helperCalls = 0;
    const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(MARKET_RESPONSE_LIMIT_BYTES + 1)); }, cancel() { cancelled = true; } });
    const headers = { 'Content-Type': 'application/json', ...(declared ? { 'Content-Length': declared } : {}) };
    const response = new Response(stream, { headers });
    response.json = response.text = response.arrayBuffer = () => { helperCalls++; throw new Error('should not read full body'); };
    await fails(requestMarketReport(markets, { transport: async () => response }), 'too_large');
    assert.equal(cancelled, true); assert.equal(helperCalls, 0);
  }
});

test('exact byte limit is accepted and multibyte chunk boundaries decode correctly', async () => {
  const base = JSON.stringify(newsPayload());
  const exact = base + ' '.repeat(MARKET_RESPONSE_LIMIT_BYTES - base.length);
  assert.deepEqual((await requestMarketReport(markets, { transport: async () => new Response(exact, { headers: { 'Content-Type': 'application/json' } }) })).records, []);
  const encoded = new TextEncoder().encode(JSON.stringify(newsPayload('markets', [{ title: '比特币市场', url: 'https://example.com/a', source_id: 'gdelt_markets', publisher: 'example.com', published_at: null, indexed_at: '2026-11-04T23:50:00Z' }])));
  const stream = new ReadableStream({ start(controller) { for (const byte of encoded) controller.enqueue(Uint8Array.of(byte)); controller.close(); } });
  const report = await requestMarketReport(markets, { transport: async () => new Response(stream, { headers: { 'Content-Type': 'application/json' } }) });
  assert.equal(report.records[0].title, '比特币市场');
});

test('missing stream is rejected without falling back to unbounded text or json', async () => {
  let reads = 0;
  const response = { ok: true, status: 200, url: '', redirected: false, type: 'basic', headers: new Headers({ 'Content-Type': 'application/json' }), body: null,
    text() { reads++; }, json() { reads++; } };
  await fails(requestMarketReport(markets, { transport: async () => response }), 'stream_unavailable'); assert.equal(reads, 0);
});

test('malformed JSON, wrong media type, invalid UTF-8 and schema failures are safe invalid-data errors', async () => {
  for (const response of [new Response('{broken', { headers: { 'Content-Type': 'application/json' } }), new Response('<html>PRIVATE</html>', { headers: { 'Content-Type': 'text/html' } }),
    new Response(Uint8Array.of(255, 254), { headers: { 'Content-Type': 'application/json' } }), payload({ error: 'PRIVATE' }),
  ]) await fails(requestMarketReport(markets, { transport: async () => response }), 'invalid_data');
  await fails(requestMarketReport(crypto, { transport: async () => payload({ id: 'btc-bitcoin', symbol: 'BTC', quotes: { USD: { price: 100 } } }) }), 'invalid_data');
});

test('network and stream exceptions do not expose diagnostic details', async () => {
  await fails(requestMarketReport(markets, { transport: async () => { throw new Error('PRIVATE_NETWORK_INFORMATION'); } }), 'network');
  const stream = new ReadableStream({ start(controller) { controller.error(new Error('PRIVATE_STREAM_INFORMATION')); } });
  await fails(requestMarketReport(markets, { transport: async () => new Response(stream, { headers: { 'Content-Type': 'application/json' } }) }), 'network');
});

test('every admitted failure aborts the transport, preserves its error and removes caller listeners', async () => {
  const cases = [
    { code: 'redirect', status: 302, bytes: '', open: true },
    { code: 'redirect', responseUrl: 'https://elsewhere.example.com/', bytes: '', open: true },
    { code: 'http', status: 403, bytes: '', open: true },
    { code: 'rate_limited', status: 429, bytes: '', open: true },
    { code: 'invalid_data', contentType: 'text/html', bytes: 'wrong media type', open: true },
    { code: 'too_large', length: String(MARKET_RESPONSE_LIMIT_BYTES + 1), bytes: '', open: true },
    { code: 'too_large', bytes: new Uint8Array(MARKET_RESPONSE_LIMIT_BYTES + 1), open: true },
    { code: 'invalid_data', bytes: '{broken' },
    { code: 'invalid_data', bytes: '{"articles":false}' },
    { code: 'invalid_data', bytes: Uint8Array.of(255) },
    { code: 'stream_unavailable', missingBody: true },
    { code: 'network', networkFailure: true },
  ];
  for (const fixture of cases) {
    const external = new AbortController();
    let transportSignal; let cancelled = 0;
    const operation = requestMarketReport(markets, { signal: external.signal, transport: async (_url, init) => {
      transportSignal = init.signal;
      if (fixture.networkFailure) throw new Error('PRIVATE_NETWORK_FAILURE');
      const body = fixture.missingBody ? null : new ReadableStream({ start(controller) {
        controller.enqueue(typeof fixture.bytes === 'string' ? new TextEncoder().encode(fixture.bytes) : fixture.bytes);
        if (!fixture.open) controller.close();
      }, cancel() { cancelled++; } });
      const response = new Response(body, { status: fixture.status ?? 200, headers: {
        'Content-Type': fixture.contentType ?? 'application/json', ...(fixture.length ? { 'Content-Length': fixture.length } : {}),
      } });
      return fixture.responseUrl ? withUrl(response, fixture.responseUrl) : response;
    } });
    await fails(operation, fixture.code);
    assert.equal(transportSignal.aborted, true, fixture.code);
    assert.equal(external.signal.aborted, false, 'the caller owns its signal');
    assert.equal(getEventListeners(external.signal, 'abort').length, 0, fixture.code);
    if (fixture.open) assert.equal(cancelled, 1, `unread ${fixture.code} body is cancelled`);
  }
});

test('successful completion aborts the finished native request and detaches caller listeners', async () => {
  const external = new AbortController(); let transportSignal;
  const result = await requestMarketReport(markets, { signal: external.signal, transport: async (_url, init) => {
    transportSignal = init.signal; return payload(newsPayload());
  } });
  assert.deepEqual(result.records, []);
  assert.equal(transportSignal.aborted, true);
  assert.equal(getEventListeners(external.signal, 'abort').length, 0);
});
