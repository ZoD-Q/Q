import {
  cleanText,
  mergeAndDeduplicateFlashes,
  parseClsTelegraphHtml,
  parseEastmoneyIndices,
  parseEastmoneyKlines,
  parseEastmoneyQuote,
  parseEastmoneySseNotices,
  parseSzseNotices,
  parseTiantianFundDetail,
  type CleanseReport,
  type FlashFeedResult,
  type FundSnapshot,
  type IndexSnapshot,
  type KlinePeriod,
  type KlineSeries,
  type SearchAssetItem,
  type StockQuote,
} from './cleanse';

export const WEALTH_TIMEOUT_MS = 10_000;
export const WEALTH_MAX_BYTES = 512 * 1024;
export const WEALTH_CACHE_MS = 60_000;

export const DEFAULT_INDICES = '1.000001,0.399001,0.399006,1.000300,1.000688';

export const PRESET_STOCKS: readonly { secid: string; code: string; name: string; tag: string }[] = [
  { secid: '1.600519', code: '600519', name: '贵州茅台', tag: '沪A' },
  { secid: '0.300750', code: '300750', name: '宁德时代', tag: '创业板' },
  { secid: '1.510300', code: '510300', name: '沪深300ETF', tag: 'ETF' },
  { secid: '1.510880', code: '510880', name: '红利ETF', tag: 'ETF' },
  { secid: '1.000001', code: '000001', name: '上证指数', tag: '指数' },
  { secid: '0.002594', code: '002594', name: '比亚迪', tag: '深A' },
  { secid: '1.601318', code: '601318', name: '中国平安', tag: '沪A' },
];

export const PRESET_FUNDS: readonly { code: string; name: string; tag: string }[] = [
  { code: '110022', name: '易方达消费行业股票A', tag: '股票型' },
  { code: '000009', name: '易方达天天理财货币A', tag: '货币型' },
  { code: '003003', name: '华夏现金增利货币A', tag: '货币型' },
  { code: '161725', name: '招商中证白酒指数A', tag: '指数型' },
  { code: '110020', name: '易方达沪深300ETF联接A', tag: '指数型' },
  { code: '005827', name: '易方达蓝筹精选混合', tag: '混合型' },
];

const KLT_BY_PERIOD: Record<Exclude<KlinePeriod, '1m'>, string> = {
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '60m': '60',
  day: '101',
  week: '102',
  month: '103',
};

export type WealthFetchOptions = {
  transport: typeof fetch;
  signal?: AbortSignal;
  force?: boolean;
};

type CacheItem<T> = { value: T; expiresAt: number };
const memoryCache = new Map<string, CacheItem<unknown>>();

export function clearWealthCache() {
  memoryCache.clear();
}

function getCached<T>(key: string, force?: boolean): T | null {
  if (force) return null;
  const hit = memoryCache.get(key);
  if (!hit) return null;
  if (Date.now() >= hit.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return hit.value as T;
}

function setCached<T>(key: string, value: T, ttlMs = WEALTH_CACHE_MS) {
  if (memoryCache.size >= 40) {
    const oldest = memoryCache.keys().next().value;
    if (oldest !== undefined) memoryCache.delete(oldest);
  }
  memoryCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

async function readBoundedText(response: Response, signal: AbortSignal): Promise<string> {
  const declared = response.headers.get('Content-Length');
  if (declared && /^\d+$/.test(declared) && Number(declared) > WEALTH_MAX_BYTES) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error('RESPONSE_TOO_LARGE');
  }
  const reader = response.body?.getReader?.();
  if (!reader) {
    const text = await response.text();
    if (text.length > WEALTH_MAX_BYTES) throw new Error('RESPONSE_TOO_LARGE');
    return text;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  let done = false;
  try {
    while (true) {
      if (signal.aborted) throw new Error('ABORTED');
      const next = await reader.read();
      if (next.done) { done = true; break; }
      if (!(next.value instanceof Uint8Array)) throw new Error('INVALID_STREAM');
      total += next.value.byteLength;
      if (total > WEALTH_MAX_BYTES) throw new Error('RESPONSE_TOO_LARGE');
      chunks.push(next.value);
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
    return new TextDecoder('utf-8', { fatal: false }).decode(merged);
  } finally {
    if (!done) void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function boundedFetchText(
  url: string,
  options: WealthFetchOptions & { method?: 'GET' | 'POST'; body?: string; contentType?: string },
): Promise<string> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), WEALTH_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      Accept: 'application/json, text/plain, text/html;q=0.9',
    };
    if (options.contentType) headers['Content-Type'] = options.contentType;
    const transport = options.transport;
    const response = await transport(url, {
      method: options.method ?? 'GET',
      body: options.body,
      headers,
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP_${response.status}`);
    return await readBoundedText(response, controller.signal);
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

async function boundedFetchJson(
  url: string,
  options: WealthFetchOptions & { method?: 'GET' | 'POST'; body?: string; contentType?: string },
): Promise<unknown> {
  const text = await boundedFetchText(url, options);
  return JSON.parse(text);
}

export async function fetchMarketIndices(
  options: WealthFetchOptions,
): Promise<{ items: IndexSnapshot[]; report: CleanseReport }> {
  const cacheKey = `indices:${DEFAULT_INDICES}`;
  const hit = getCached<{ items: IndexSnapshot[]; report: CleanseReport }>(cacheKey, options.force);
  if (hit) return hit;

  const url = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&secids=${encodeURIComponent(DEFAULT_INDICES)}&fields=f2,f3,f4,f12,f13,f14,f124`;
  const raw = await boundedFetchJson(url, options);
  const parsed = parseEastmoneyIndices(raw);
  setCached(cacheKey, parsed);
  return parsed;
}

export async function fetchStockQuote(secid: string, options: WealthFetchOptions): Promise<StockQuote> {
  if (!/^[01]\.\d{6}$/.test(secid)) throw new Error('INVALID_SECID');
  const cacheKey = `quote:${secid}`;
  const hit = getCached<StockQuote>(cacheKey, options.force);
  if (hit) return hit;

  const url = `https://push2.eastmoney.com/api/qt/stock/get?secid=${encodeURIComponent(secid)}&fltt=2&invt=2&fields=f43,f44,f45,f46,f47,f48,f50,f57,f58,f59,f60,f86,f168,f169,f170,f171,f116,f117,f162,f167`;
  const raw = await boundedFetchJson(url, options);
  const parsed = parseEastmoneyQuote(raw, secid);
  setCached(cacheKey, parsed);
  return parsed;
}

export async function fetchStockKline(
  secid: string,
  period: KlinePeriod,
  limit: number,
  options: WealthFetchOptions,
): Promise<KlineSeries> {
  if (!/^[01]\.\d{6}$/.test(secid)) throw new Error('INVALID_SECID');
  const safeLimit = Math.max(20, Math.min(180, Math.round(limit)));
  const cacheKey = `kline:${secid}:${period}:${safeLimit}`;
  const hit = getCached<KlineSeries>(cacheKey, options.force);
  if (hit) return hit;

  const url = period === '1m'
    ? `https://push2his.eastmoney.com/api/qt/stock/trends2/get?secid=${encodeURIComponent(secid)}&fields1=f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13&fields2=f51,f52,f53,f54,f55,f56,f57,f58&ndays=1&iscr=0`
    : `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(secid)}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=${KLT_BY_PERIOD[period]}&fqt=1&end=20500101&lmt=${safeLimit}`;

  const raw = await boundedFetchJson(url, options);
  const parsed = parseEastmoneyKlines(raw, secid, period);
  setCached(cacheKey, parsed);
  return parsed;
}

export async function fetchFundBundle(code: string, options: WealthFetchOptions): Promise<FundSnapshot> {
  if (!/^\d{6}$/.test(code)) throw new Error('INVALID_FUND_CODE');
  const cacheKey = `fund:${code}`;
  const hit = getCached<FundSnapshot>(cacheKey, options.force);
  if (hit) return hit;

  const baseUrl = `https://fundmobapi.eastmoney.com/FundMApi/FundBaseTypeInformation.ashx?FCODE=${code}&deviceid=Wap&plat=Wap&product=EFund&version=2.0.0`;
  const summaryUrl = `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNFInfo?Fcodes=${code}&pageIndex=1&pageSize=5&plat=Android&appType=ttjj&product=EFund&Version=1&deviceid=Wap`;
  const histUrl = `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNHisNetList?FCODE=${code}&IsShareNet=true&pageIndex=1&pagesize=60&deviceid=Wap&plat=Wap&product=EFund&version=2.0.0`;
  const holdUrl = `https://fundmobapi.eastmoney.com/FundMNewApi/FundMNInverstPosition?FCODE=${code}&deviceid=Wap&plat=Wap&product=EFund&version=2.0.0`;

  const [baseRes, summaryRes, histRes, holdRes] = await Promise.allSettled([
    boundedFetchJson(baseUrl, options),
    boundedFetchJson(summaryUrl, options),
    boundedFetchJson(histUrl, options),
    boundedFetchJson(holdUrl, options),
  ]);
  if (baseRes.status !== 'fulfilled' && summaryRes.status !== 'fulfilled' && histRes.status !== 'fulfilled') {
    throw baseRes.reason;
  }

  const presetName = PRESET_FUNDS.find(item => item.code === code)?.name;
  const parsed = parseTiantianFundDetail(
    baseRes.status === 'fulfilled' ? baseRes.value : null,
    histRes.status === 'fulfilled' ? histRes.value : null,
    holdRes.status === 'fulfilled' ? holdRes.value : null,
    code,
    Date.now(),
    summaryRes.status === 'fulfilled' ? summaryRes.value : null,
    presetName,
  );
  setCached(cacheKey, parsed);
  return parsed;
}

export type FlashFeedOutcome = FlashFeedResult & {
  sourceErrors: { source: 'cls_telegraph' | 'szse_notice' | 'sse_notice'; label: readonly [string, string]; reason: string }[];
};

export async function fetchFinancialFlashes(options: WealthFetchOptions): Promise<FlashFeedOutcome> {
  const cacheKey = 'flashes:all';
  const hit = getCached<FlashFeedOutcome>(cacheKey, options.force);
  if (hit) return hit;

  const today = new Date(Date.now() + 8 * 60 * 60_000);
  const endDate = today.toISOString().slice(0, 10);
  const startDate = new Date(today.getTime() - 10 * 24 * 60 * 60_000).toISOString().slice(0, 10);

  const [clsRes, szseRes, sseRes] = await Promise.allSettled([
    boundedFetchText('https://m.cls.cn/telegraph', options).then(html => parseClsTelegraphHtml(html)),
    boundedFetchJson('https://www.szse.cn/api/disc/announcement/annList', {
      ...options,
      method: 'POST',
      contentType: 'application/json',
      body: JSON.stringify({
        seDate: [startDate, endDate],
        channelCode: ['listedNotice_disc'],
        pageSize: 20,
        pageNum: 1,
      }),
    }).then(json => parseSzseNotices(json)),
    boundedFetchJson(
      'https://np-anotice-stock.eastmoney.com/api/security/ann?sr=-1&page_size=20&page_index=1&ann_type=SHA&client_source=web&f_node=0&s_node=0',
      options,
    ).then(json => parseEastmoneySseNotices(json)),
  ]);

  const feeds: { items: FlashFeedResult['items']; report: CleanseReport }[] = [];
  const sourceErrors: FlashFeedOutcome['sourceErrors'] = [];

  if (clsRes.status === 'fulfilled') feeds.push(clsRes.value);
  else sourceErrors.push({ source: 'cls_telegraph', label: ['财联社电报', 'CLS Telegraph'], reason: String(clsRes.reason?.message ?? 'network') });

  if (szseRes.status === 'fulfilled') feeds.push(szseRes.value);
  else sourceErrors.push({ source: 'szse_notice', label: ['深交所公告', 'SZSE Notice'], reason: String(szseRes.reason?.message ?? 'network') });

  if (sseRes.status === 'fulfilled') feeds.push(sseRes.value);
  else sourceErrors.push({ source: 'sse_notice', label: ['上交所公告', 'SSE Notice'], reason: String(sseRes.reason?.message ?? 'network') });

  const merged = mergeAndDeduplicateFlashes(feeds);
  const outcome: FlashFeedOutcome = { ...merged, sourceErrors };
  if (merged.items.length > 0) setCached(cacheKey, outcome);
  return outcome;
}

export async function searchEastmoneyAssets(
  keyword: string,
  mode: 'stock' | 'fund',
  options: WealthFetchOptions,
): Promise<SearchAssetItem[]> {
  const term = keyword.trim();
  if (!term) return [];

  if (mode === 'stock') {
    const url = `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(term)}&type=14&token=D43BF722C8E33BDC906FB84D85E326E8&count=8`;
    const raw = await boundedFetchJson(url, options) as { QuotationCodeTable?: { Data?: Record<string, unknown>[] } };
    const rows = Array.isArray(raw?.QuotationCodeTable?.Data) ? raw.QuotationCodeTable.Data : [];
    const results: SearchAssetItem[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      const quoteId = cleanText(row.QuoteID, 16);
      const code = cleanText(row.Code, 12);
      const name = cleanText(row.Name, 32);
      const badge = cleanText(row.SecurityTypeName, 16) ?? '行情';
      if (!quoteId || !code || !name || !/^[01]\.\d{6}$/.test(quoteId) || seen.has(quoteId)) continue;
      seen.add(quoteId);
      results.push({ kind: 'stock', id: quoteId, code, name, badge });
    }
    return results;
  }

  const url = `https://fundsuggest.eastmoney.com/FundSearch/api/FundSearchAPI.ashx?m=1&key=${encodeURIComponent(term)}`;
  const raw = await boundedFetchJson(url, options) as { Datas?: Record<string, unknown>[] };
  const rows = Array.isArray(raw?.Datas) ? raw.Datas : [];
  const results: SearchAssetItem[] = [];
  const seen = new Set<string>();
  for (const row of rows.slice(0, 10)) {
    const code = cleanText(row.CODE, 12);
    const name = cleanText(row.NAME, 48);
    const info = row.FundBaseInfo && typeof row.FundBaseInfo === 'object' ? row.FundBaseInfo as Record<string, unknown> : null;
    const badge = cleanText(info?.FTYPE, 16) ?? '基金';
    if (!code || !name || !/^\d{6}$/.test(code) || seen.has(code)) continue;
    seen.add(code);
    results.push({ kind: 'fund', id: code, code, name, badge });
  }
  return results;
}
