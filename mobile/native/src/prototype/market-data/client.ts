import {
  MarketDataError, marketSource, cryptoReadRequest, cryptoTrajectoryRequest, attachCryptoTrajectory,
  parseCryptoReport, parseFilingsReport, parseNewsCache, validateMarketQuery, marketDirectReadAllowed,
} from './core';
import { resolveApiUrl } from '../../services/api-target.mjs';
import type { MarketQuery, MarketReport } from './core';
export { MarketDataError, marketErrorText } from './core';

export const MARKET_RESPONSE_LIMIT_BYTES = 512 * 1024;
export const MARKET_TIMEOUT_MS = 10_000;
export type MarketRequestOptions = {
  transport: typeof fetch;
  signal?: AbortSignal;
  platform?: string;
  apiBaseUrl?: string;
  token?: string;
};

function retryAfter(value: string | null): number | null {
  if (!value) return null;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? Math.min(ms, 24 * 60 * 60_000) : null;
}
function abortable<T>(promise: Promise<T>, signal: AbortSignal, abortError: () => MarketDataError): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(abortError());
    if (signal.aborted) { void promise.then(() => undefined, () => undefined); reject(abortError()); return; }
    signal.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}
async function readBounded(response: Response, signal: AbortSignal, abortError: () => MarketDataError): Promise<string> {
  const declared = response.headers.get('Content-Length');
  if (declared !== null && /^\d+$/.test(declared) && Number(declared) > MARKET_RESPONSE_LIMIT_BYTES) {
    void response.body?.cancel().catch(() => undefined);
    throw new MarketDataError('too_large');
  }
  const reader = response.body?.getReader?.();
  if (!reader) throw new MarketDataError('stream_unavailable');
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  let complete = false;
  let total = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      if (signal.aborted) throw abortError();
      const result = await abortable(reader.read(), signal, abortError);
      if (signal.aborted) throw abortError();
      if (result.done) { complete = true; break; }
      if (!(result.value instanceof Uint8Array)) throw new MarketDataError('invalid_data');
      total += result.value.byteLength;
      if (total > MARKET_RESPONSE_LIMIT_BYTES) throw new MarketDataError('too_large');
      chunks.push(result.value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw new MarketDataError('invalid_data'); }
  } finally {
    signal.removeEventListener('abort', cancel);
    if (!complete) cancel();
    reader.releaseLock();
  }
}

async function readJsonResponse(response: Response, controller: AbortController, abortError: () => MarketDataError): Promise<unknown> {
  const contentType = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (!contentType || contentType !== 'application/json') {
    void response.body?.cancel().catch(() => undefined);
    throw new MarketDataError('invalid_data');
  }
  const body = await readBounded(response, controller.signal, abortError);
  if (controller.signal.aborted) throw abortError();
  try { return JSON.parse(body); } catch { throw new MarketDataError('invalid_data'); }
}

/** Fixed-source reads. A Q token is used only for Q's own news API. */
export async function requestMarketReport(query: MarketQuery, options: MarketRequestOptions): Promise<MarketReport> {
  let valid: MarketQuery;
  try { valid = validateMarketQuery(query); }
  catch { throw new MarketDataError('invalid_query'); }
  const source = marketSource(valid);
  const news = valid.kind === 'news';
  let requestUrl = source.url;
  if (valid.kind === 'news') {
    const base = resolveApiUrl(options.apiBaseUrl ?? process.env.EXPO_PUBLIC_API_URL);
    try {
      const url = new URL(base);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('invalid origin');
      if (options.token && url.protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]', '10.0.2.2'].includes(url.hostname)) throw new Error('insecure API origin');
      requestUrl = `${base}/v1/market-data/news?${new URLSearchParams({ topic: valid.topic })}`;
    } catch { throw new MarketDataError('news_service_unavailable'); }
  }
  if (options.signal?.aborted) throw new MarketDataError('cancelled');
  if (!marketDirectReadAllowed(valid, options.platform ?? process.env.EXPO_OS)) throw new MarketDataError('browser_unsupported');
  const controller = new AbortController();
  let timedOut = false;
  const abortError = () => new MarketDataError(timedOut ? 'timeout' : 'cancelled');
  const cancel = () => controller.abort();
  options.signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, MARKET_TIMEOUT_MS);
  const postOnce = async (url: string, body: string): Promise<unknown> => {
    const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': 'application/json' };
    // Browser fetch must not receive the options object as its `this` value.
    const transport = options.transport;
    const pending = transport(url, { method: 'POST', body, headers, credentials: 'omit', redirect: 'error', cache: 'no-store',
      referrerPolicy: 'no-referrer', signal: controller.signal,
    }).then(response => {
      if (controller.signal.aborted) {
        void response.body?.cancel().catch(() => undefined);
        throw abortError();
      }
      return response;
    });
    const response = await abortable(pending, controller.signal, abortError);
    if (response.redirected || response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)
      || (response.url && response.url !== url)) {
      void response.body?.cancel().catch(() => undefined);
      throw new MarketDataError('redirect');
    }
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      throw new MarketDataError(response.status === 429 ? 'rate_limited' : 'http', response.status, response.status === 429 ? retryAfter(response.headers.get('Retry-After')) : null);
    }
    return readJsonResponse(response, controller, abortError);
  };
  try {
    if (valid.kind === 'crypto') {
      // Step 1: latest round. Step 2: bounded read-only historical round probes in one batch.
      const first = await postOnce(requestUrl, JSON.stringify(cryptoReadRequest(valid)));
      if (controller.signal.aborted) throw abortError();
      const fetchedAt = new Date().toISOString();
      const report = parseCryptoReport(first, valid, fetchedAt);
      const latestRoundId = extractLatestRoundId(first);
      const probes = cryptoTrajectoryRequest(valid, latestRoundId);
      // Trajectory is a bounded enrichment: probe errors degrade to the plain latest-round report.
      if (probes.length === 0) return report;
      try {
        const second = await postOnce(requestUrl, JSON.stringify(probes));
        if (controller.signal.aborted) throw abortError();
        return attachCryptoTrajectory(report, second, latestRoundId);
      } catch (error) {
        if (controller.signal.aborted) throw abortError();
        if (error instanceof MarketDataError && error.code === 'cancelled') throw error;
        return report;
      }
    }
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (news && options.token) headers.Authorization = `Bearer ${options.token}`;
    if (source.id === 'sec') headers['User-Agent'] = 'Q-Public-Research/0.1 (+https://q.kaicloudpay.com)';
    // Browser fetch must not receive the options object as its `this` value.
    const transport = options.transport;
    const pending = transport(requestUrl, {
      method: 'GET', headers, credentials: 'omit', redirect: 'error', cache: 'no-store',
      referrerPolicy: 'no-referrer', signal: controller.signal,
    }).then(response => {
      if (controller.signal.aborted) {
        void response.body?.cancel().catch(() => undefined);
        throw abortError();
      }
      return response;
    });
    const response = await abortable(pending, controller.signal, abortError);
    if (response.redirected || response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)
      || (response.url && response.url !== requestUrl)) {
      void response.body?.cancel().catch(() => undefined);
      throw new MarketDataError('redirect');
    }
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      if (news && [404, 501].includes(response.status)) throw new MarketDataError('news_service_unavailable', response.status);
      throw new MarketDataError(response.status === 429 ? 'rate_limited' : 'http', response.status, response.status === 429 ? retryAfter(response.headers.get('Retry-After')) : null);
    }
    const data = await readJsonResponse(response, controller, abortError);
    if (controller.signal.aborted) throw abortError();
    if (valid.kind === 'filings') return parseFilingsReport(data, valid, new Date().toISOString());
    return parseNewsCache(data, valid);
  } catch (error) {
    if (controller.signal.aborted) throw abortError();
    if (error instanceof MarketDataError) throw error;
    throw new MarketDataError('network');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', cancel);
    // Expo reader.cancel() only stops delivery; abort also terminates the native transfer.
    // Do this after catch has selected the outcome, preserving its original error code.
    controller.abort();
  }
}

/** The latest-round id from the already-verified step-1 batch; step 2 never re-reads it. */
function extractLatestRoundId(value: unknown): bigint {
  const round = Array.isArray(value) ? objectRow(value, 3) : null;
  const result = round && typeof round.result === 'string' ? round.result : null;
  if (!result || !/^0x[0-9a-fA-F]{320}$/.test(result)) throw new MarketDataError('invalid_data');
  return BigInt(`0x${result.slice(2, 66)}`);
}
function objectRow(value: unknown[], id: number): { result?: unknown } | null {
  const row = value.find(item => item && typeof item === 'object' && !Array.isArray(item) && (item as Record<string, unknown>).id === id);
  return row ? row as { result?: unknown } : null;
}
