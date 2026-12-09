import {
  cleanText,
  formatEpochMinuteCst,
  normalizeMinuteTimestamp,
  parseEastmoneyKlines,
  parseEastmoneyQuote,
  parseFiniteNumber,
  type KlineCandle,
  type KlinePeriod,
  type KlineSeries,
  type StockQuote,
} from '../wealth/cleanse';

export type CryptoSymbol = 'BTC' | 'ETH' | 'SOL' | 'BNB' | 'XRP' | 'DOGE';
export type CryptoInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

export const CRYPTO_ASSETS: readonly { symbol: CryptoSymbol; zh: string; en: string; decimals: number }[] = [
  { symbol: 'BTC', zh: '比特币', en: 'Bitcoin', decimals: 2 },
  { symbol: 'ETH', zh: '以太坊', en: 'Ethereum', decimals: 2 },
  { symbol: 'SOL', zh: '索拉纳', en: 'Solana', decimals: 2 },
  { symbol: 'BNB', zh: '币安币', en: 'BNB', decimals: 2 },
  { symbol: 'XRP', zh: '瑞波币', en: 'XRP', decimals: 4 },
  { symbol: 'DOGE', zh: '狗狗币', en: 'Dogecoin', decimals: 5 },
];

export type CryptoTicker = {
  symbol: CryptoSymbol;
  nameZh: string;
  nameEn: string;
  decimals: number;
  price: number | null;
  change: number | null;
  changePct: number | null;
  high24h: number | null;
  low24h: number | null;
  open24h: number | null;
  volume24h: number | null;
  quoteVolume24h: number | null;
  updatedAtMinute: string;
};

export type CryptoBundle = {
  ticker: CryptoTicker;
  series: KlineSeries;
};

export type GlobalCompanyItem = {
  secid: string;
  ticker: string;
  nameZh: string;
  nameEn: string;
  market: 'US' | 'HK' | 'CN';
  sectorZh: string;
  sectorEn: string;
};

export const GLOBAL_COMPANIES: readonly GlobalCompanyItem[] = [
  { secid: '105.NVDA', ticker: 'NVDA', nameZh: '英伟达', nameEn: 'NVIDIA', market: 'US', sectorZh: '半导体与AI算力', sectorEn: 'Semiconductors & AI' },
  { secid: '105.AAPL', ticker: 'AAPL', nameZh: '苹果', nameEn: 'Apple', market: 'US', sectorZh: '消费电子与生态', sectorEn: 'Consumer Tech' },
  { secid: '105.MSFT', ticker: 'MSFT', nameZh: '微软', nameEn: 'Microsoft', market: 'US', sectorZh: '云计算与软件', sectorEn: 'Cloud & Software' },
  { secid: '105.GOOGL', ticker: 'GOOGL', nameZh: '谷歌', nameEn: 'Alphabet', market: 'US', sectorZh: '搜索、云与AI', sectorEn: 'Internet & AI' },
  { secid: '105.AMZN', ticker: 'AMZN', nameZh: '亚马逊', nameEn: 'Amazon', market: 'US', sectorZh: '电商与云计算', sectorEn: 'E-commerce & Cloud' },
  { secid: '105.TSLA', ticker: 'TSLA', nameZh: '特斯拉', nameEn: 'Tesla', market: 'US', sectorZh: '智能电动车与能源', sectorEn: 'EV & Energy' },
  { secid: '105.META', ticker: 'META', nameZh: 'Meta', nameEn: 'Meta Platforms', market: 'US', sectorZh: '社交与AI', sectorEn: 'Social & AI' },
  { secid: '106.TSM', ticker: 'TSM', nameZh: '台积电', nameEn: 'TSMC', market: 'US', sectorZh: '晶圆代工', sectorEn: 'Foundry' },
  { secid: '105.AMD', ticker: 'AMD', nameZh: '超威半导体', nameEn: 'AMD', market: 'US', sectorZh: '芯片与数据中心', sectorEn: 'Semiconductors' },
  { secid: '105.AVGO', ticker: 'AVGO', nameZh: '博通', nameEn: 'Broadcom', market: 'US', sectorZh: '通信与AI芯片', sectorEn: 'Semiconductors' },
  { secid: '106.BABA', ticker: 'BABA', nameZh: '阿里巴巴(美)', nameEn: 'Alibaba', market: 'US', sectorZh: '电商与云', sectorEn: 'E-commerce & Cloud' },
  { secid: '105.PDD', ticker: 'PDD', nameZh: '拼多多', nameEn: 'PDD Holdings', market: 'US', sectorZh: '跨境与电商', sectorEn: 'E-commerce' },
  { secid: '116.00700', ticker: '00700.HK', nameZh: '腾讯控股', nameEn: 'Tencent', market: 'HK', sectorZh: '社交、游戏与云', sectorEn: 'Internet & Gaming' },
  { secid: '116.09988', ticker: '09988.HK', nameZh: '阿里巴巴-W', nameEn: 'Alibaba HK', market: 'HK', sectorZh: '电商与云计算', sectorEn: 'E-commerce & Cloud' },
  { secid: '116.01810', ticker: '01810.HK', nameZh: '小米集团-W', nameEn: 'Xiaomi', market: 'HK', sectorZh: '消费电子与汽车', sectorEn: 'Hardware & EV' },
  { secid: '116.03690', ticker: '03690.HK', nameZh: '美团-W', nameEn: 'Meituan', market: 'HK', sectorZh: '本地生活服务', sectorEn: 'Local Services' },
  { secid: '1.600519', ticker: '600519.SH', nameZh: '贵州茅台', nameEn: 'Kweichow Moutai', market: 'CN', sectorZh: '高端消费', sectorEn: 'Consumer Staples' },
  { secid: '0.300750', ticker: '300750.SZ', nameZh: '宁德时代', nameEn: 'CATL', market: 'CN', sectorZh: '动力电池与储能', sectorEn: 'EV Battery' },
  { secid: '0.002594', ticker: '002594.SZ', nameZh: '比亚迪', nameEn: 'BYD', market: 'CN', sectorZh: '新能源汽车', sectorEn: 'NEV' },
  { secid: '1.601318', ticker: '601318.SH', nameZh: '中国平安', nameEn: 'Ping An', market: 'CN', sectorZh: '综合金融与保险', sectorEn: 'Insurance & Finance' },
  { secid: '1.688981', ticker: '688981.SH', nameZh: '中芯国际', nameEn: 'SMIC', market: 'CN', sectorZh: '晶圆制造', sectorEn: 'Semiconductors' },
];

export function matchGlobalCompanies(query: string): GlobalCompanyItem[] {
  const term = query.trim().toLowerCase();
  if (!term) return [...GLOBAL_COMPANIES.slice(0, 8)];
  return GLOBAL_COMPANIES.filter(c =>
    `${c.ticker} ${c.nameZh} ${c.nameEn} ${c.sectorZh} ${c.sectorEn} ${c.market}`.toLowerCase().includes(term),
  );
}

const OKX_BAR: Record<CryptoInterval, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '1h': '1H',
  '4h': '4H',
  '1d': '1D',
};

const INTERVAL_TO_PERIOD: Record<CryptoInterval, KlinePeriod> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '1h': '60m',
  '4h': '60m',
  '1d': 'day',
};

function attachMA(candles: KlineCandle[]): KlineCandle[] {
  const ma = (idx: number, win: number): number | null => {
    if (idx + 1 < win) return null;
    let sum = 0;
    for (let i = idx - win + 1; i <= idx; i++) sum += candles[i].close;
    return Number((sum / win).toFixed(6));
  };
  return candles.map((c, idx) => ({ ...c, ma5: ma(idx, 5), ma10: ma(idx, 10), ma20: ma(idx, 20) }));
}

function mapCandlesToSeries(
  symbol: CryptoSymbol,
  meta: (typeof CRYPTO_ASSETS)[number],
  interval: CryptoInterval,
  rawRows: { tsMs: number; open: number; high: number; low: number; close: number; volume: number; amount: number }[],
  preClose: number | null,
  nowMs: number,
): KlineSeries {
  const byTime = new Map<string, { tsMs: number; candle: KlineCandle }>();
  let droppedAnomaly = 0;
  let droppedDuplicate = 0;

  for (const r of rawRows) {
    if (!Number.isFinite(r.open) || !Number.isFinite(r.high) || !Number.isFinite(r.low) || !Number.isFinite(r.close)) {
      droppedAnomaly += 1; continue;
    }
    if (r.open <= 0 || r.high <= 0 || r.low <= 0 || r.close <= 0 || r.high < r.low || r.open < r.low || r.open > r.high || r.close < r.low || r.close > r.high) {
      droppedAnomaly += 1; continue;
    }
    if (r.volume < 0 || r.amount < 0) { droppedAnomaly += 1; continue; }
    const time = formatEpochMinuteCst(r.tsMs);
    if (byTime.has(time)) droppedDuplicate += 1;
    const change = Number((r.close - r.open).toFixed(meta.decimals));
    const changePct = r.open > 0 ? Number(((change / r.open) * 100).toFixed(2)) : null;
    byTime.set(time, {
      tsMs: r.tsMs,
      candle: {
        time,
        minutePrecision: true,
        open: r.open,
        close: r.close,
        high: r.high,
        low: r.low,
        volume: r.volume,
        amount: r.amount,
        amplitudePct: r.low > 0 ? Number((((r.high - r.low) / r.low) * 100).toFixed(2)) : null,
        changePct,
        change,
        turnoverPct: null,
        avgPrice: r.volume > 0 ? Number((r.amount / r.volume).toFixed(meta.decimals)) : null,
        ma5: null,
        ma10: null,
        ma20: null,
      },
    });
  }

  const candles = attachMA([...byTime.values()].sort((a, b) => a.tsMs - b.tsMs).map(x => x.candle));
  return {
    secid: `${symbol}USDT`,
    code: `${symbol}/USDT`,
    name: meta.zh,
    period: INTERVAL_TO_PERIOD[interval],
    decimals: meta.decimals,
    preClose,
    candles,
    report: {
      source: 'eastmoney_kline',
      sourceName: ['加密实时K线', 'Crypto K-line'],
      fetchedAtMinute: formatEpochMinuteCst(nowMs),
      sourceTimeMinute: candles.at(-1)?.time ?? null,
      rawCount: rawRows.length,
      validCount: candles.length,
      droppedAnomaly,
      droppedInvalid: 0,
      droppedDuplicate,
      unclearFields: [],
    },
  };
}

async function fetchJsonWithTimeout(url: string, transport: typeof fetch, signal?: AbortSignal): Promise<unknown> {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await transport(url, {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function fetchFromBinance(symbol: CryptoSymbol, interval: CryptoInterval, transport: typeof fetch, signal?: AbortSignal): Promise<CryptoBundle> {
  const meta = CRYPTO_ASSETS.find(a => a.symbol === symbol)!;
  const pair = `${symbol}USDT`;
  const [tickerRaw, klineRaw] = await Promise.all([
    fetchJsonWithTimeout(`https://data-api.binance.vision/api/v3/ticker/24hr?symbol=${pair}`, transport, signal),
    fetchJsonWithTimeout(`https://data-api.binance.vision/api/v3/klines?symbol=${pair}&interval=${interval}&limit=96`, transport, signal),
  ]);
  const t = tickerRaw as Record<string, unknown>;
  const rows = Array.isArray(klineRaw) ? klineRaw : [];
  const parsedRows = rows.flatMap(entry => {
    if (!Array.isArray(entry) || entry.length < 8) return [];
    return [{
      tsMs: Number(entry[0]),
      open: Number(entry[1]),
      high: Number(entry[2]),
      low: Number(entry[3]),
      close: Number(entry[4]),
      volume: Number(entry[5]),
      amount: Number(entry[7]),
    }];
  });

  const nowMs = Date.now();
  const open24h = parseFiniteNumber(t.openPrice, { positive: true }).value;
  const ticker: CryptoTicker = {
    symbol,
    nameZh: meta.zh,
    nameEn: meta.en,
    decimals: meta.decimals,
    price: parseFiniteNumber(t.lastPrice, { positive: true }).value,
    change: parseFiniteNumber(t.priceChange).value,
    changePct: parseFiniteNumber(t.priceChangePercent).value,
    high24h: parseFiniteNumber(t.highPrice, { positive: true }).value,
    low24h: parseFiniteNumber(t.lowPrice, { positive: true }).value,
    open24h,
    volume24h: parseFiniteNumber(t.volume, { min: 0 }).value,
    quoteVolume24h: parseFiniteNumber(t.quoteVolume, { min: 0 }).value,
    updatedAtMinute: formatEpochMinuteCst(typeof t.closeTime === 'number' && Number.isFinite(t.closeTime) ? t.closeTime : nowMs),
  };
  return { ticker, series: mapCandlesToSeries(symbol, meta, interval, parsedRows, open24h, nowMs) };
}

async function fetchFromOkx(symbol: CryptoSymbol, interval: CryptoInterval, transport: typeof fetch, signal?: AbortSignal): Promise<CryptoBundle> {
  const meta = CRYPTO_ASSETS.find(a => a.symbol === symbol)!;
  const instId = `${symbol}-USDT`;
  const [tickerRaw, klineRaw] = await Promise.all([
    fetchJsonWithTimeout(`https://www.okx.com/api/v5/market/ticker?instId=${instId}`, transport, signal),
    fetchJsonWithTimeout(`https://www.okx.com/api/v5/market/candles?instId=${instId}&bar=${OKX_BAR[interval]}&limit=96`, transport, signal),
  ]);
  const tData = (tickerRaw as { data?: Record<string, unknown>[] })?.data?.[0] ?? {};
  const rows = Array.isArray((klineRaw as { data?: unknown[] })?.data) ? (klineRaw as { data: unknown[] }).data : [];
  const parsedRows = rows.flatMap(entry => {
    if (!Array.isArray(entry) || entry.length < 7) return [];
    return [{
      tsMs: Number(entry[0]),
      open: Number(entry[1]),
      high: Number(entry[2]),
      low: Number(entry[3]),
      close: Number(entry[4]),
      volume: Number(entry[5]),
      amount: Number(entry[7] ?? entry[6]),
    }];
  });

  const nowMs = Date.now();
  const last = parseFiniteNumber(tData.last, { positive: true }).value;
  const open24h = parseFiniteNumber(tData.open24h, { positive: true }).value;
  const change = last !== null && open24h !== null ? Number((last - open24h).toFixed(meta.decimals)) : null;
  const changePct = change !== null && open24h ? Number(((change / open24h) * 100).toFixed(2)) : null;

  const ticker: CryptoTicker = {
    symbol,
    nameZh: meta.zh,
    nameEn: meta.en,
    decimals: meta.decimals,
    price: last,
    change,
    changePct,
    high24h: parseFiniteNumber(tData.high24h, { positive: true }).value,
    low24h: parseFiniteNumber(tData.low24h, { positive: true }).value,
    open24h,
    volume24h: parseFiniteNumber(tData.vol24h, { min: 0 }).value,
    quoteVolume24h: parseFiniteNumber(tData.volCcy24h, { min: 0 }).value,
    updatedAtMinute: formatEpochMinuteCst(Number(tData.ts) || nowMs),
  };
  return { ticker, series: mapCandlesToSeries(symbol, meta, interval, parsedRows, open24h, nowMs) };
}

export async function fetchCryptoBundle(
  symbol: CryptoSymbol,
  interval: CryptoInterval,
  transport: typeof fetch,
  signal?: AbortSignal,
): Promise<CryptoBundle> {
  try {
    return await fetchFromBinance(symbol, interval, transport, signal);
  } catch {
    if (signal?.aborted) throw new Error('ABORTED');
    return await fetchFromOkx(symbol, interval, transport, signal);
  }
}

export type GlobalCompanyBundle = {
  company: GlobalCompanyItem;
  quote: StockQuote;
  series: KlineSeries;
};

export async function fetchGlobalCompanyBundle(
  company: GlobalCompanyItem,
  transport: typeof fetch,
  signal?: AbortSignal,
): Promise<GlobalCompanyBundle> {
  const quoteUrl = `https://push2.eastmoney.com/api/qt/stock/get?secid=${encodeURIComponent(company.secid)}&fltt=2&invt=2&fields=f43,f44,f45,f46,f47,f48,f50,f57,f58,f59,f60,f86,f168,f169,f170,f171,f116,f117,f162,f167`;
  const klineUrl = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(company.secid)}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=101&fqt=1&end=20500101&lmt=90`;
  const [quoteRaw, klineRaw] = await Promise.all([
    fetchJsonWithTimeout(quoteUrl, transport, signal),
    fetchJsonWithTimeout(klineUrl, transport, signal),
  ]);
  const quote = parseEastmoneyQuote(quoteRaw, company.secid);
  const series = parseEastmoneyKlines(klineRaw, company.secid, 'day');
  return { company, quote, series };
}

export type LiveNewsTopic = 'central_banks' | 'fed' | 'markets' | 'crypto' | 'technology';

export type LiveNewsItem = {
  id: string;
  title: string;
  summary: string | null;
  publishedAtMinute: string;
  tag: string;
};

const FAST_COLUMN_BY_TOPIC: Record<LiveNewsTopic, string> = {
  central_banks: '101',
  fed: '103',
  markets: '102',
  crypto: '103',
  technology: '105',
};

const TOPIC_TAG_ZH: Record<LiveNewsTopic, string> = {
  central_banks: '央行与宏观',
  fed: '全球与美联储',
  markets: '金融市场',
  crypto: '全球资产与加密',
  technology: '科技与产业',
};

const ANN_TYPE_BY_TOPIC: Record<LiveNewsTopic, string> = {
  central_banks: 'SHA',
  fed: 'SHA',
  markets: 'A',
  crypto: 'SZA',
  technology: 'KCB',
};

async function fetchFallbackAnnouncements(
  topic: LiveNewsTopic,
  transport: typeof fetch,
  signal?: AbortSignal,
): Promise<LiveNewsItem[]> {
  const annType = ANN_TYPE_BY_TOPIC[topic] ?? 'A';
  const url = `https://np-anotice-stock.eastmoney.com/api/security/ann?sr=-1&page_size=20&page_index=1&ann_type=${annType}&client_source=web&f_node=0&s_node=0`;
  const raw = await fetchJsonWithTimeout(url, transport, signal) as { data?: { list?: Record<string, unknown>[] } };
  const list = Array.isArray(raw?.data?.list) ? raw.data.list : [];
  const seen = new Set<string>();
  const items: LiveNewsItem[] = [];
  const nowMs = Date.now();

  for (const row of list) {
    const id = cleanText(row.art_code, 48);
    const title = cleanText(row.title_ch ?? row.title, 160);
    const ts = normalizeMinuteTimestamp(row.display_time ?? row.eiTime ?? row.notice_date, nowMs);
    if (!id || !title || !ts) continue;
    const fp = `${ts.formatted}:${title.slice(0, 40)}`;
    if (seen.has(fp)) continue;
    seen.add(fp);
    const codes = Array.isArray(row.codes) ? row.codes : [];
    const first = codes[0] && typeof codes[0] === 'object' ? codes[0] as Record<string, unknown> : null;
    const stockTag = cleanText(first?.short_name, 24);
    const columns = Array.isArray(row.columns) ? row.columns : [];
    const colName = columns[0] && typeof columns[0] === 'object' ? cleanText((columns[0] as Record<string, unknown>).column_name, 24) : null;
    items.push({
      id,
      title,
      summary: colName ? `${TOPIC_TAG_ZH[topic]} · ${colName}` : null,
      publishedAtMinute: ts.formatted,
      tag: stockTag ?? TOPIC_TAG_ZH[topic],
    });
  }
  return items;
}

export async function fetchLiveNewsByTopic(
  topic: LiveNewsTopic,
  transport: typeof fetch,
  signal?: AbortSignal,
): Promise<LiveNewsItem[]> {
  const column = FAST_COLUMN_BY_TOPIC[topic] ?? '102';
  const url = `https://np-weblist.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=${column}&sortEnd=&pageSize=20&req_trace=1`;
  try {
    const raw = await fetchJsonWithTimeout(url, transport, signal) as { data?: { fastNewsList?: Record<string, unknown>[] } };
    const list = Array.isArray(raw?.data?.fastNewsList) ? raw.data.fastNewsList : [];
    const seen = new Set<string>();
    const items: LiveNewsItem[] = [];
    const nowMs = Date.now();

    for (const row of list) {
      const id = cleanText(row.code, 48);
      const title = cleanText(row.title, 140) ?? cleanText(row.summary, 140);
      const summaryRaw = cleanText(row.summary, 280);
      const summary = summaryRaw && summaryRaw !== title ? summaryRaw : null;
      const ts = normalizeMinuteTimestamp(row.showTime, nowMs);
      if (!id || !title || !ts) continue;
      const fp = `${ts.formatted}:${title.slice(0, 40)}`;
      if (seen.has(fp)) continue;
      seen.add(fp);
      items.push({
        id,
        title,
        summary,
        publishedAtMinute: ts.formatted,
        tag: TOPIC_TAG_ZH[topic],
      });
    }
    if (items.length > 0) return items;
  } catch {
    if (signal?.aborted) throw new Error('ABORTED');
  }
  return fetchFallbackAnnouncements(topic, transport, signal);
}
