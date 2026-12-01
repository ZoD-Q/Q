export type WealthLocale = 'zh' | 'en';

export type WealthSourceId =
  | 'eastmoney_quote'
  | 'eastmoney_kline'
  | 'eastmoney_trends'
  | 'eastmoney_indices'
  | 'tiantian_fund'
  | 'cls_telegraph'
  | 'szse_notice'
  | 'sse_notice';

export type KlinePeriod = '1m' | '5m' | '15m' | '30m' | '60m' | 'day' | 'week' | 'month';

export type CleanseReport = {
  source: WealthSourceId;
  sourceName: readonly [string, string];
  fetchedAtMinute: string;
  sourceTimeMinute: string | null;
  rawCount: number;
  validCount: number;
  droppedAnomaly: number;
  droppedInvalid: number;
  droppedDuplicate: number;
  unclearFields: string[];
};

export type IndexSnapshot = {
  secid: string;
  code: string;
  name: string;
  price: number | null;
  change: number | null;
  changePct: number | null;
  updatedAtMinute: string | null;
};

export type StockQuote = {
  secid: string;
  code: string;
  name: string;
  marketLabel: readonly [string, string];
  decimals: number;
  price: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  preClose: number | null;
  change: number | null;
  changePct: number | null;
  amplitudePct: number | null;
  turnoverPct: number | null;
  volumeHands: number | null;
  amountCny: number | null;
  volumeRatio: number | null;
  peDynamic: number | null;
  pbRatio: number | null;
  totalMarketCap: number | null;
  floatMarketCap: number | null;
  updatedAtMinute: string | null;
  report: CleanseReport;
};

export type KlineCandle = {
  time: string;
  minutePrecision: boolean;
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number | null;
  amount: number | null;
  amplitudePct: number | null;
  changePct: number | null;
  change: number | null;
  turnoverPct: number | null;
  avgPrice: number | null;
  ma5: number | null;
  ma10: number | null;
  ma20: number | null;
};

export type KlineSeries = {
  secid: string;
  code: string;
  name: string;
  period: KlinePeriod;
  decimals: number;
  preClose: number | null;
  candles: KlineCandle[];
  report: CleanseReport;
};

export type FundHolding = {
  code: string;
  name: string;
  secid: string | null;
  ratioPct: number | null;
  changeType: string | null;
  changePct: number | null;
  industry: string | null;
};

export type FundNavPoint = {
  date: string;
  unitNav: number;
  accNav: number | null;
  dailyChangePct: number | null;
};

export type FundSnapshot = {
  code: string;
  name: string;
  fundType: string | null;
  unitNav: number | null;
  accNav: number | null;
  navDate: string | null;
  dailyChangePct: number | null;
  return1m: number | null;
  rank1m: string | null;
  return3m: number | null;
  rank3m: string | null;
  return6m: number | null;
  rank6m: string | null;
  return1y: number | null;
  rank1y: string | null;
  buyStatus: string | null;
  redeemStatus: string | null;
  sourceFeeRate: string | null;
  discountFeeRate: string | null;
  minPurchaseCny: number | null;
  riskLevel: string | null;
  fundSizeCny: number | null;
  company: string | null;
  manager: string | null;
  updatedAtMinute: string | null;
  history: FundNavPoint[];
  holdings: FundHolding[];
  report: CleanseReport;
};

export type FinancialFlashItem = {
  id: string;
  source: 'cls_telegraph' | 'szse_notice' | 'sse_notice';
  sourceLabel: readonly [string, string];
  title: string;
  summary: string | null;
  publishedAtMinute: string;
  importance: 'high' | 'normal';
  stockCode: string | null;
  stockName: string | null;
  tags: string[];
  url: string | null;
};

export type FlashFeedResult = {
  items: FinancialFlashItem[];
  reports: CleanseReport[];
};

export type SearchAssetItem = {
  kind: 'stock' | 'fund';
  id: string;
  code: string;
  name: string;
  badge: string;
};

export const UNCLEAR_ZH = '不清楚';
export const UNCLEAR_EN = 'Unclear';

export function unclearLabel(locale: WealthLocale): string {
  return locale === 'zh' ? UNCLEAR_ZH : UNCLEAR_EN;
}

const MIN_VALID_YEAR = 1990;
const MAX_FUTURE_DRIFT_MS = 48 * 60 * 60_000;
const MAX_PRICE = 10_000_000;
const MAX_AMOUNT = 1e16;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Format an epoch millisecond timestamp to UTC+8 YYYY-MM-DD HH:mm. */
export function formatEpochMinuteCst(epochMs: number): string {
  const cst = new Date(epochMs + 8 * 60 * 60_000);
  return `${cst.getUTCFullYear()}-${pad2(cst.getUTCMonth() + 1)}-${pad2(cst.getUTCDate())} ${pad2(cst.getUTCHours())}:${pad2(cst.getUTCMinutes())}`;
}

export function normalizeMinuteTimestamp(
  value: unknown,
  nowMs: number = Date.now(),
): { formatted: string; minutePrecision: boolean; epochMs: number } | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const epochMs = value > 1e11 ? value : value * 1000;
    if (!Number.isFinite(epochMs)) return null;
    const year = new Date(epochMs + 8 * 60 * 60_000).getUTCFullYear();
    if (year < MIN_VALID_YEAR || epochMs > nowMs + MAX_FUTURE_DRIFT_MS) return null;
    return { formatted: formatEpochMinuteCst(epochMs), minutePrecision: true, epochMs };
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '-' || trimmed === '--') return null;

  const fullMatch = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?::\d{1,3}|\.\d{1,3})?)?/.exec(trimmed);
  if (fullMatch) {
    const [, y, m, d, hh, mm, ss] = fullMatch;
    const year = Number(y);
    const month = Number(m);
    const day = Number(d);
    const hour = Number(hh);
    const minute = Number(mm);
    const second = ss ? Number(ss) : 0;
    if (year < MIN_VALID_YEAR || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
    const epochMs = Date.UTC(year, month - 1, day, hour - 8, minute, second);
    if (!Number.isFinite(epochMs) || epochMs > nowMs + MAX_FUTURE_DRIFT_MS) return null;
    const verify = new Date(epochMs + 8 * 60 * 60_000);
    if (verify.getUTCFullYear() !== year || verify.getUTCMonth() + 1 !== month || verify.getUTCDate() !== day) return null;
    return { formatted: `${y}-${m}-${d} ${hh}:${mm}`, minutePrecision: true, epochMs };
  }

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    const year = Number(y);
    const month = Number(m);
    const day = Number(d);
    if (year < MIN_VALID_YEAR || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const epochMs = Date.UTC(year, month - 1, day, 7, 0, 0);
    if (!Number.isFinite(epochMs) || epochMs > nowMs + MAX_FUTURE_DRIFT_MS) return null;
    const verify = new Date(epochMs + 8 * 60 * 60_000);
    if (verify.getUTCFullYear() !== year || verify.getUTCMonth() + 1 !== month || verify.getUTCDate() !== day) return null;
    return { formatted: `${y}-${m}-${d}`, minutePrecision: false, epochMs };
  }

  return null;
}

export function cleanText(value: unknown, maxLen = 240): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned === '-' || cleaned === '--' || cleaned === 'null' || cleaned === 'undefined') return null;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}

export function parseFiniteNumber(
  value: unknown,
  options: { min?: number; max?: number; positive?: boolean } = {},
): { value: number | null; anomaly: boolean } {
  if (value === null || value === undefined || value === '' || value === '-' || value === '--') {
    return { value: null, anomaly: false };
  }
  const num = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim().replace(/%$/, '')) : Number.NaN;
  if (!Number.isFinite(num)) return { value: null, anomaly: true };
  if (options.positive && num <= 0) return { value: null, anomaly: true };
  if (options.min !== undefined && num < options.min) return { value: null, anomaly: true };
  if (options.max !== undefined && num > options.max) return { value: null, anomaly: true };
  return { value: num, anomaly: false };
}

export function validatePublicHttpsUrl(value: unknown, allowedHosts: readonly string[]): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    const ok = allowedHosts.some(allowed => host === allowed || host.endsWith(`.${allowed}`));
    return ok ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function marketLabelForSecid(secid: string): readonly [string, string] {
  if (secid.startsWith('1.000')) return ['上证指数', 'SSE Index'];
  if (secid.startsWith('0.399')) return ['深证指数', 'SZSE Index'];
  if (secid.startsWith('1.5') || secid.startsWith('0.15')) return ['场内 ETF', 'ETF'];
  if (secid.startsWith('1.688')) return ['科创板', 'STAR'];
  if (secid.startsWith('1.')) return ['沪市 A 股', 'SSE A'];
  if (secid.startsWith('0.300') || secid.startsWith('0.301')) return ['创业板', 'ChiNext'];
  if (secid.startsWith('0.')) return ['深市 A 股', 'SZSE A'];
  return ['公开行情', 'Public Quote'];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function parseEastmoneyIndices(raw: unknown, nowMs: number = Date.now()): { items: IndexSnapshot[]; report: CleanseReport } {
  const root = asRecord(raw);
  const data = asRecord(root?.data);
  const diff = Array.isArray(data?.diff) ? data.diff : [];
  const fetchedAtMinute = formatEpochMinuteCst(nowMs);
  const items: IndexSnapshot[] = [];
  const seen = new Set<string>();
  let droppedAnomaly = 0;
  let droppedInvalid = 0;
  let droppedDuplicate = 0;
  const unclearFields = new Set<string>();
  let latestEpoch = 0;

  for (const entry of diff) {
    const row = asRecord(entry);
    if (!row) { droppedInvalid += 1; continue; }
    const code = cleanText(row.f12, 16);
    const name = cleanText(row.f14, 32);
    const market = typeof row.f13 === 'number' && (row.f13 === 0 || row.f13 === 1) ? row.f13 : null;
    if (!code || !name || market === null || !/^\d{6}$/.test(code)) {
      droppedInvalid += 1;
      continue;
    }
    const secid = `${market}.${code}`;
    if (seen.has(secid)) { droppedDuplicate += 1; continue; }
    const price = parseFiniteNumber(row.f2, { positive: true, max: MAX_PRICE });
    const changePct = parseFiniteNumber(row.f3, { min: -50, max: 50 });
    const change = parseFiniteNumber(row.f4, { min: -MAX_PRICE, max: MAX_PRICE });
    if (price.anomaly || changePct.anomaly || change.anomaly) {
      droppedAnomaly += 1;
      continue;
    }
    const ts = normalizeMinuteTimestamp(row.f124, nowMs);
    if (ts && ts.epochMs > latestEpoch) latestEpoch = ts.epochMs;
    if (price.value === null) unclearFields.add(`${name}·最新点位`);
    if (changePct.value === null) unclearFields.add(`${name}·涨跌幅`);
    if (!ts) unclearFields.add(`${name}·行情时间`);
    seen.add(secid);
    items.push({
      secid,
      code,
      name,
      price: price.value,
      change: change.value,
      changePct: changePct.value,
      updatedAtMinute: ts ? ts.formatted : null,
    });
  }

  return {
    items,
    report: {
      source: 'eastmoney_indices',
      sourceName: ['东方财富·大盘指数', 'Eastmoney · Indices'],
      fetchedAtMinute,
      sourceTimeMinute: latestEpoch > 0 ? formatEpochMinuteCst(latestEpoch) : null,
      rawCount: diff.length,
      validCount: items.length,
      droppedAnomaly,
      droppedInvalid,
      droppedDuplicate,
      unclearFields: [...unclearFields],
    },
  };
}

export function parseEastmoneyQuote(raw: unknown, expectedSecid: string, nowMs: number = Date.now()): StockQuote {
  const root = asRecord(raw);
  const data = asRecord(root?.data);
  if (!data) throw new Error('INVALID_QUOTE_PAYLOAD');
  const code = cleanText(data.f57, 16);
  const name = cleanText(data.f58, 48);
  if (!code || !name) throw new Error('INVALID_QUOTE_IDENTITY');

  const decimalsRaw = parseFiniteNumber(data.f59, { min: 0, max: 4 });
  const decimals = decimalsRaw.value !== null ? Math.round(decimalsRaw.value) : 2;
  const unclearFields: string[] = [];
  let droppedAnomaly = 0;

  const pick = (
    field: unknown,
    label: string,
    opts: { min?: number; max?: number; positive?: boolean } = {},
  ): number | null => {
    const parsed = parseFiniteNumber(field, opts);
    if (parsed.anomaly) {
      droppedAnomaly += 1;
      unclearFields.push(label);
      return null;
    }
    if (parsed.value === null) unclearFields.push(label);
    return parsed.value;
  };

  const price = pick(data.f43, '最新价', { positive: true, max: MAX_PRICE });
  const high = pick(data.f44, '最高价', { positive: true, max: MAX_PRICE });
  const low = pick(data.f45, '最低价', { positive: true, max: MAX_PRICE });
  const open = pick(data.f46, '今开', { positive: true, max: MAX_PRICE });
  const preClose = pick(data.f60, '昨收', { positive: true, max: MAX_PRICE });

  // Cross-field OHLC consistency check
  let validHigh = high;
  let validLow = low;
  if (validHigh !== null && validLow !== null && validHigh < validLow) {
    droppedAnomaly += 1;
    validHigh = null;
    validLow = null;
    unclearFields.push('最高/最低价异常');
  }

  const volumeHands = pick(data.f47, '成交量', { min: 0, max: MAX_AMOUNT });
  const amountCny = pick(data.f48, '成交额', { min: 0, max: MAX_AMOUNT });
  const volumeRatio = pick(data.f50, '量比', { min: 0, max: 1000 });
  const turnoverPct = pick(data.f168, '换手率', { min: 0, max: 100 });
  const change = pick(data.f169, '涨跌额', { min: -MAX_PRICE, max: MAX_PRICE });
  const changePct = pick(data.f170, '涨跌幅', { min: -100, max: 1000 });
  const amplitudePct = pick(data.f171, '振幅', { min: 0, max: 1000 });
  const totalMarketCap = pick(data.f116, '总市值', { min: 0, max: MAX_AMOUNT });
  const floatMarketCap = pick(data.f117, '流通市值', { min: 0, max: MAX_AMOUNT });
  const peDynamic = pick(data.f162, '动态市盈率', { min: -100000, max: 100000 });
  const pbRatio = pick(data.f167, '市净率', { min: -1000, max: 10000 });

  const ts = normalizeMinuteTimestamp(data.f86, nowMs);
  if (!ts) unclearFields.push('行情时间');

  return {
    secid: expectedSecid,
    code,
    name,
    marketLabel: marketLabelForSecid(expectedSecid),
    decimals,
    price,
    open,
    high: validHigh,
    low: validLow,
    preClose,
    change,
    changePct,
    amplitudePct,
    turnoverPct,
    volumeHands,
    amountCny,
    volumeRatio,
    peDynamic,
    pbRatio,
    totalMarketCap,
    floatMarketCap,
    updatedAtMinute: ts ? ts.formatted : null,
    report: {
      source: 'eastmoney_quote',
      sourceName: ['东方财富·实时行情', 'Eastmoney · Quote'],
      fetchedAtMinute: formatEpochMinuteCst(nowMs),
      sourceTimeMinute: ts ? ts.formatted : null,
      rawCount: 1,
      validCount: price !== null ? 1 : 0,
      droppedAnomaly,
      droppedInvalid: 0,
      droppedDuplicate: 0,
      unclearFields: [...new Set(unclearFields)],
    },
  };
}

function attachMovingAverages(candles: KlineCandle[]): KlineCandle[] {
  const ma = (index: number, window: number): number | null => {
    if (index + 1 < window) return null;
    let sum = 0;
    for (let i = index - window + 1; i <= index; i++) sum += candles[i].close;
    return Number((sum / window).toFixed(4));
  };
  return candles.map((candle, index) => ({
    ...candle,
    ma5: ma(index, 5),
    ma10: ma(index, 10),
    ma20: ma(index, 20),
  }));
}

export function parseEastmoneyKlines(
  raw: unknown,
  secid: string,
  period: KlinePeriod,
  nowMs: number = Date.now(),
): KlineSeries {
  const root = asRecord(raw);
  const data = asRecord(root?.data);
  if (!data) throw new Error('INVALID_KLINE_PAYLOAD');
  const code = cleanText(data.code, 16) ?? secid.split('.')[1] ?? secid;
  const name = cleanText(data.name, 48) ?? code;
  const decimalsRaw = parseFiniteNumber(data.decimal, { min: 0, max: 4 });
  const decimals = decimalsRaw.value !== null ? Math.round(decimalsRaw.value) : 2;
  const preCloseRaw = parseFiniteNumber(data.preClose ?? data.preKPrice ?? data.prePrice, { positive: true, max: MAX_PRICE });

  const isIntraday = period === '1m';
  const rows = isIntraday
    ? (Array.isArray(data.trends) ? data.trends : [])
    : (Array.isArray(data.klines) ? data.klines : []);

  let droppedAnomaly = 0;
  let droppedInvalid = 0;
  let droppedDuplicate = 0;
  const unclearFields = new Set<string>();
  const byTime = new Map<string, { epochMs: number; candle: KlineCandle }>();

  for (const entry of rows) {
    if (typeof entry !== 'string') { droppedInvalid += 1; continue; }
    const parts = entry.split(',');
    if (parts.length < 7) { droppedInvalid += 1; continue; }
    const ts = normalizeMinuteTimestamp(parts[0], nowMs);
    if (!ts) { droppedInvalid += 1; continue; }

    const open = parseFiniteNumber(parts[1], { positive: true, max: MAX_PRICE });
    const close = parseFiniteNumber(parts[2], { positive: true, max: MAX_PRICE });
    const high = parseFiniteNumber(parts[3], { positive: true, max: MAX_PRICE });
    const low = parseFiniteNumber(parts[4], { positive: true, max: MAX_PRICE });

    if (open.value === null || close.value === null || high.value === null || low.value === null) {
      droppedAnomaly += 1;
      continue;
    }
    if (high.value < low.value || open.value < low.value || open.value > high.value || close.value < low.value || close.value > high.value) {
      droppedAnomaly += 1;
      continue;
    }

    const volume = parseFiniteNumber(parts[5], { min: 0, max: MAX_AMOUNT });
    const amount = parseFiniteNumber(parts[6], { min: 0, max: MAX_AMOUNT });
    if (volume.anomaly || amount.anomaly) {
      droppedAnomaly += 1;
      continue;
    }

    let amplitudePct: number | null = null;
    let changePct: number | null = null;
    let change: number | null = null;
    let turnoverPct: number | null = null;
    let avgPrice: number | null = null;

    if (isIntraday) {
      const avg = parseFiniteNumber(parts[7], { positive: true, max: MAX_PRICE });
      avgPrice = avg.value;
      if (preCloseRaw.value !== null && preCloseRaw.value > 0) {
        change = Number((close.value - preCloseRaw.value).toFixed(decimals));
        changePct = Number(((change / preCloseRaw.value) * 100).toFixed(2));
      }
    } else {
      const amp = parseFiniteNumber(parts[7], { min: 0, max: 1000 });
      const chgPct = parseFiniteNumber(parts[8], { min: -100, max: 1000 });
      const chg = parseFiniteNumber(parts[9], { min: -MAX_PRICE, max: MAX_PRICE });
      const turn = parseFiniteNumber(parts[10], { min: 0, max: 100 });
      amplitudePct = amp.value;
      changePct = chgPct.value;
      change = chg.value;
      turnoverPct = turn.value;
      if (turnoverPct === null) unclearFields.add('K线换手率');
    }

    if (byTime.has(ts.formatted)) {
      droppedDuplicate += 1;
    }
    byTime.set(ts.formatted, {
      epochMs: ts.epochMs,
      candle: {
        time: ts.formatted,
        minutePrecision: ts.minutePrecision,
        open: open.value,
        close: close.value,
        high: high.value,
        low: low.value,
        volume: volume.value,
        amount: amount.value,
        amplitudePct,
        changePct,
        change,
        turnoverPct,
        avgPrice,
        ma5: null,
        ma10: null,
        ma20: null,
      },
    });
  }

  const ordered = [...byTime.values()]
    .sort((a, b) => a.epochMs - b.epochMs)
    .map(item => item.candle);
  const candles = attachMovingAverages(ordered);
  const latestTime = candles.length ? candles[candles.length - 1].time : null;
  if (preCloseRaw.value === null) unclearFields.add('昨收基准价');

  return {
    secid,
    code,
    name,
    period,
    decimals,
    preClose: preCloseRaw.value,
    candles,
    report: {
      source: isIntraday ? 'eastmoney_trends' : 'eastmoney_kline',
      sourceName: isIntraday
        ? ['东方财富·分时走势', 'Eastmoney · Intraday']
        : ['东方财富·K线行情', 'Eastmoney · K-line'],
      fetchedAtMinute: formatEpochMinuteCst(nowMs),
      sourceTimeMinute: latestTime,
      rawCount: rows.length,
      validCount: candles.length,
      droppedAnomaly,
      droppedInvalid,
      droppedDuplicate,
      unclearFields: [...unclearFields],
    },
  };
}

const FUND_RISK_MAP: Record<string, string> = {
  '1': 'R1 低风险',
  '2': 'R2 中低风险',
  '3': 'R3 中风险',
  '4': 'R4 中高风险',
  '5': 'R5 高风险',
};

export function parseTiantianFundDetail(
  baseRaw: unknown,
  historyRaw: unknown,
  holdingsRaw: unknown,
  expectedCode: string,
  nowMs: number = Date.now(),
  summaryFallbackRaw?: unknown,
  fallbackName?: string,
): FundSnapshot {
  const baseRoot = asRecord(baseRaw);
  const base = asRecord(baseRoot?.Datas);
  const fallbackRoot = asRecord(summaryFallbackRaw);
  const fallbackList = Array.isArray(fallbackRoot?.Datas) ? fallbackRoot.Datas : [];
  const fallback = asRecord(fallbackList.find(item => asRecord(item)?.FCODE === expectedCode) ?? fallbackList[0]);

  const unclearFields = new Set<string>();
  let droppedAnomaly = 0;
  let droppedInvalid = 0;
  let droppedDuplicate = 0;

  // Cleanse historical NAV list first so it can also act as a fallback for latest NAV
  const histRoot = asRecord(historyRaw);
  const histRows = Array.isArray(histRoot?.Datas) ? histRoot.Datas : [];
  const navByDate = new Map<string, { epochMs: number; point: FundNavPoint }>();
  for (const rowRaw of histRows) {
    const row = asRecord(rowRaw);
    if (!row) { droppedInvalid += 1; continue; }
    const d = normalizeMinuteTimestamp(row.FSRQ, nowMs);
    const nav = parseFiniteNumber(row.DWJZ, { positive: true, max: 10000 });
    if (!d || nav.value === null) {
      if (nav.anomaly) droppedAnomaly += 1; else droppedInvalid += 1;
      continue;
    }
    const acc = parseFiniteNumber(row.LJJZ, { positive: true, max: 10000 });
    const chg = parseFiniteNumber(row.JZZZL, { min: -50, max: 50 });
    if (navByDate.has(d.formatted)) droppedDuplicate += 1;
    navByDate.set(d.formatted, {
      epochMs: d.epochMs,
      point: {
        date: d.formatted,
        unitNav: nav.value,
        accNav: acc.value,
        dailyChangePct: chg.value,
      },
    });
  }
  const history = [...navByDate.values()].sort((a, b) => a.epochMs - b.epochMs).map(x => x.point);
  const latestHist = history.at(-1) ?? null;

  if (!base && !fallback && !latestHist) throw new Error('INVALID_FUND_PAYLOAD');

  const code = cleanText(base?.FCODE ?? fallback?.FCODE, 12) ?? expectedCode;
  const name = cleanText(base?.SHORTNAME ?? fallback?.SHORTNAME ?? fallbackName, 64) ?? code;

  const pickNum = (val: unknown, label: string, opts: { min?: number; max?: number; positive?: boolean } = {}) => {
    const parsed = parseFiniteNumber(val, opts);
    if (parsed.anomaly) {
      droppedAnomaly += 1;
      unclearFields.add(label);
      return null;
    }
    if (parsed.value === null) unclearFields.add(label);
    return parsed.value;
  };
  const pickText = (val: unknown, label: string, maxLen = 64) => {
    const t = cleanText(val, maxLen);
    if (!t) unclearFields.add(label);
    return t;
  };

  const formatRank = (rankVal: unknown, totalVal: unknown, label: string): string | null => {
    const r = parseFiniteNumber(rankVal, { positive: true, max: 100000 }).value;
    const t = parseFiniteNumber(totalVal, { positive: true, max: 100000 }).value;
    if (r === null || t === null || r > t) {
      unclearFields.add(label);
      return null;
    }
    return `${Math.round(r)}/${Math.round(t)}`;
  };

  const unitNav = pickNum(base?.DWJZ ?? fallback?.NAV ?? latestHist?.unitNav, '单位净值', { positive: true, max: 10000 });
  const accNav = pickNum(base?.LJJZ ?? fallback?.ACCNAV ?? latestHist?.accNav, '累计净值', { positive: true, max: 10000 });
  const navDateParsed = normalizeMinuteTimestamp(base?.FSRQ ?? fallback?.PDATE ?? latestHist?.date, nowMs);
  if (!navDateParsed) unclearFields.add('净值日期');
  const dailyChangePct = pickNum(base?.RZDF ?? fallback?.NAVCHGRT ?? latestHist?.dailyChangePct, '日涨跌幅', { min: -50, max: 50 });

  const return1m = pickNum(base?.SYL_Y, '近1月收益', { min: -100, max: 1000 });
  const rank1m = formatRank(base?.RANKM, base?.MSC, '近1月排名');
  const return3m = pickNum(base?.SYL_3Y, '近3月收益', { min: -100, max: 1000 });
  const rank3m = formatRank(base?.RANKQ, base?.QSC, '近3月排名');
  const return6m = pickNum(base?.SYL_6Y, '近6月收益', { min: -100, max: 2000 });
  const rank6m = formatRank(base?.RANKHY, base?.HYSC, '近6月排名');
  const return1y = pickNum(base?.SYL_1N, '近1年收益', { min: -100, max: 5000 });
  const rank1y = formatRank(base?.RANKY, base?.YSC, '近1年排名');

  const riskRaw = cleanText(base?.RISKLEVEL, 8);
  const riskLevel = riskRaw && FUND_RISK_MAP[riskRaw] ? FUND_RISK_MAP[riskRaw] : null;
  if (!riskLevel) unclearFields.add('风险等级');

  const buyStatus = pickText(base?.SGZT, '申购状态', 24);
  const redeemStatus = pickText(base?.SHZT, '赎回状态', 24);
  const sourceFeeRate = pickText(base?.SOURCERATE, '原申购费率', 16);
  const discountFeeRate = pickText(base?.RATE, '折后费率', 16);
  const minPurchaseCny = pickNum(base?.MINSG, '起购金额', { min: 0, max: 1e9 });
  const fundSizeCny = pickNum(base?.ENDNAV, '最新规模', { min: 0, max: MAX_AMOUNT });
  const company = pickText(base?.JJGS, '基金公司', 48);
  const manager = pickText(base?.JJJL, '基金经理', 48);
  const fundType = pickText(base?.FTYPE, '基金类型', 24);

  // Cleanse top holdings
  const holdRoot = asRecord(holdingsRaw);
  const holdDatas = asRecord(holdRoot?.Datas);
  const holdRows = Array.isArray(holdDatas?.fundStocks) ? holdDatas.fundStocks : [];
  const holdings: FundHolding[] = [];
  const seenHoldings = new Set<string>();
  for (const rowRaw of holdRows) {
    const row = asRecord(rowRaw);
    if (!row) { droppedInvalid += 1; continue; }
    const stockCode = cleanText(row.GPDM, 16);
    const stockName = cleanText(row.GPJC, 32);
    if (!stockCode || !stockName) { droppedInvalid += 1; continue; }
    if (seenHoldings.has(stockCode)) { droppedDuplicate += 1; continue; }
    seenHoldings.add(stockCode);
    const ratio = parseFiniteNumber(row.JZBL, { min: 0, max: 100 });
    if (ratio.anomaly) { droppedAnomaly += 1; continue; }
    const chg = parseFiniteNumber(row.PCTNVCHG, { min: -100, max: 100 });
    const mkt = cleanText(row.NEWTEXCH, 4);
    const secid = /^\d{6}$/.test(stockCode) && (mkt === '0' || mkt === '1') ? `${mkt}.${stockCode}` : null;
    holdings.push({
      code: stockCode,
      name: stockName,
      secid,
      ratioPct: ratio.value,
      changeType: cleanText(row.PCTNVCHGTYPE, 16),
      changePct: chg.value,
      industry: cleanText(row.INDEXNAME, 24),
    });
  }

  const fetchedAtMinute = formatEpochMinuteCst(nowMs);
  const rawCount = 1 + histRows.length + holdRows.length;
  const validCount = 1 + history.length + holdings.length;

  return {
    code,
    name,
    fundType,
    unitNav,
    accNav,
    navDate: navDateParsed ? navDateParsed.formatted : null,
    dailyChangePct,
    return1m,
    rank1m,
    return3m,
    rank3m,
    return6m,
    rank6m,
    return1y,
    rank1y,
    buyStatus,
    redeemStatus,
    sourceFeeRate,
    discountFeeRate,
    minPurchaseCny,
    riskLevel,
    fundSizeCny,
    company,
    manager,
    updatedAtMinute: fetchedAtMinute,
    history,
    holdings,
    report: {
      source: 'tiantian_fund',
      sourceName: ['天天基金·结构化数据', 'Tiantian Fund'],
      fetchedAtMinute,
      sourceTimeMinute: navDateParsed ? navDateParsed.formatted : null,
      rawCount,
      validCount,
      droppedAnomaly,
      droppedInvalid,
      droppedDuplicate,
      unclearFields: [...unclearFields],
    },
  };
}

function extractBalancedJsonObject(source: string, openBraceIndex: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = openBraceIndex; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(openBraceIndex, i + 1);
    }
  }
  return null;
}

function extractNextDataJson(html: string): unknown {
  const match = /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (match?.[1]) {
    try { return JSON.parse(match[1]); } catch { /* fall through */ }
  }
  const marker = html.indexOf('__NEXT_DATA__');
  if (marker >= 0) {
    const start = html.indexOf('{', marker);
    if (start >= 0) {
      const jsonText = extractBalancedJsonObject(html, start);
      if (jsonText) {
        try { return JSON.parse(jsonText); } catch { return null; }
      }
    }
  }
  return null;
}

function findRollDataArray(node: unknown, depth = 0): unknown[] {
  if (depth > 8 || !node || typeof node !== 'object') return [];
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findRollDataArray(item, depth + 1);
      if (found.length) return found;
    }
    return [];
  }
  const obj = node as Record<string, unknown>;
  for (const key of ['roll_data', 'telegraphList']) {
    if (Array.isArray(obj[key]) && (obj[key] as unknown[]).length > 0) {
      return obj[key] as unknown[];
    }
  }
  for (const value of Object.values(obj)) {
    if (value && typeof value === 'object') {
      const found = findRollDataArray(value, depth + 1);
      if (found.length) return found;
    }
  }
  return [];
}

export function parseClsTelegraphHtml(html: string, nowMs: number = Date.now()): { items: FinancialFlashItem[]; report: CleanseReport } {
  const fetchedAtMinute = formatEpochMinuteCst(nowMs);
  const nextData = extractNextDataJson(html);
  const rows = findRollDataArray(nextData);

  let droppedAnomaly = 0;
  let droppedInvalid = 0;
  let droppedDuplicate = 0;
  const unclearFields = new Set<string>();
  const seenFingerprints = new Set<string>();
  const items: FinancialFlashItem[] = [];
  let latestEpoch = 0;

  for (const rowRaw of rows) {
    const row = asRecord(rowRaw);
    if (!row) { droppedInvalid += 1; continue; }
    if (row.is_ad === 1 || row.is_fad === 1) { droppedAnomaly += 1; continue; }
    const id = row.id !== undefined && row.id !== null ? String(row.id) : null;
    const rawTitle = cleanText(row.title, 140);
    const rawBrief = cleanText(row.brief ?? row.content, 280);
    const title = rawTitle ?? rawBrief;
    const summary = rawTitle && rawBrief && rawBrief !== rawTitle ? rawBrief : null;
    const ts = normalizeMinuteTimestamp(row.ctime ?? row.modified_time, nowMs);
    if (!id || !title || !ts) { droppedInvalid += 1; continue; }

    const fingerprint = `cls:${ts.formatted}:${title.slice(0, 48)}`;
    if (seenFingerprints.has(fingerprint)) { droppedDuplicate += 1; continue; }
    seenFingerprints.add(fingerprint);

    if (ts.epochMs > latestEpoch) latestEpoch = ts.epochMs;
    const level = cleanText(row.level, 4);
    const importance: 'high' | 'normal' = level === 'A' || level === 'B' || row.bold === 1 ? 'high' : 'normal';
    const subjects = Array.isArray(row.subjects) ? row.subjects : [];
    const tags: string[] = [];
    for (const s of subjects) {
      const sObj = asRecord(s);
      const sName = cleanText(sObj?.subject_name, 20);
      if (sName && !tags.includes(sName) && tags.length < 3) tags.push(sName);
    }
    const url = validatePublicHttpsUrl(row.shareurl, ['cls.cn']);
    if (!url) unclearFields.add('部分快讯原文链接');

    items.push({
      id: `cls-${id}`,
      source: 'cls_telegraph',
      sourceLabel: ['财联社电报', 'CLS Telegraph'],
      title,
      summary,
      publishedAtMinute: ts.formatted,
      importance,
      stockCode: null,
      stockName: null,
      tags,
      url,
    });
  }

  return {
    items,
    report: {
      source: 'cls_telegraph',
      sourceName: ['财联社·实时电报', 'CLS Telegraph'],
      fetchedAtMinute,
      sourceTimeMinute: latestEpoch > 0 ? formatEpochMinuteCst(latestEpoch) : null,
      rawCount: rows.length,
      validCount: items.length,
      droppedAnomaly,
      droppedInvalid,
      droppedDuplicate,
      unclearFields: [...unclearFields],
    },
  };
}

export function parseSzseNotices(raw: unknown, nowMs: number = Date.now()): { items: FinancialFlashItem[]; report: CleanseReport } {
  const fetchedAtMinute = formatEpochMinuteCst(nowMs);
  const root = asRecord(raw);
  const rows = Array.isArray(root?.data) ? root.data : [];
  let droppedAnomaly = 0;
  let droppedInvalid = 0;
  let droppedDuplicate = 0;
  const unclearFields = new Set<string>();
  const seen = new Set<string>();
  const items: FinancialFlashItem[] = [];
  let latestEpoch = 0;

  for (const rowRaw of rows) {
    const row = asRecord(rowRaw);
    if (!row) { droppedInvalid += 1; continue; }
    const title = cleanText(row.title, 160);
    const ts = normalizeMinuteTimestamp(row.publishTime, nowMs);
    if (!title || !ts) { droppedInvalid += 1; continue; }

    const codes = Array.isArray(row.secCode) ? row.secCode : [];
    const names = Array.isArray(row.secName) ? row.secName : [];
    const stockCode = cleanText(codes[0], 12);
    const stockName = cleanText(names[0], 32);
    if (stockCode && !/^\d{6}$/.test(stockCode)) { droppedAnomaly += 1; continue; }

    const fingerprint = `szse:${stockCode ?? ''}:${ts.formatted}:${title.slice(0, 48)}`;
    if (seen.has(fingerprint)) { droppedDuplicate += 1; continue; }
    seen.add(fingerprint);

    if (ts.epochMs > latestEpoch) latestEpoch = ts.epochMs;
    const attach = cleanText(row.attachPath, 240);
    const url = attach && attach.startsWith('/')
      ? validatePublicHttpsUrl(`https://disc.static.szse.cn/download${attach}`, ['szse.cn'])
      : null;
    if (!url) unclearFields.add('部分深交所公告附件链接');

    items.push({
      id: `szse-${cleanText(row.id, 64) ?? fingerprint}`,
      source: 'szse_notice',
      sourceLabel: ['深交所公告', 'SZSE Notice'],
      title,
      summary: null,
      publishedAtMinute: ts.formatted,
      importance: /异常波动|停牌|重组|业绩预告|分红|回购/.test(title) ? 'high' : 'normal',
      stockCode,
      stockName,
      tags: [stockCode ? `${stockCode} ${stockName ?? ''}`.trim() : '深交所'],
      url,
    });
  }

  return {
    items,
    report: {
      source: 'szse_notice',
      sourceName: ['深交所·官方公告', 'SZSE Disclosures'],
      fetchedAtMinute,
      sourceTimeMinute: latestEpoch > 0 ? formatEpochMinuteCst(latestEpoch) : null,
      rawCount: rows.length,
      validCount: items.length,
      droppedAnomaly,
      droppedInvalid,
      droppedDuplicate,
      unclearFields: [...unclearFields],
    },
  };
}

export function parseEastmoneySseNotices(raw: unknown, nowMs: number = Date.now()): { items: FinancialFlashItem[]; report: CleanseReport } {
  const fetchedAtMinute = formatEpochMinuteCst(nowMs);
  const root = asRecord(raw);
  const data = asRecord(root?.data);
  const rows = Array.isArray(data?.list) ? data.list : [];
  let droppedAnomaly = 0;
  let droppedInvalid = 0;
  let droppedDuplicate = 0;
  const unclearFields = new Set<string>();
  const seen = new Set<string>();
  const items: FinancialFlashItem[] = [];
  let latestEpoch = 0;

  for (const rowRaw of rows) {
    const row = asRecord(rowRaw);
    if (!row) { droppedInvalid += 1; continue; }
    const title = cleanText(row.title_ch ?? row.title, 160);
    const ts = normalizeMinuteTimestamp(row.display_time ?? row.eiTime ?? row.notice_date, nowMs);
    if (!title || !ts) { droppedInvalid += 1; continue; }

    const codes = Array.isArray(row.codes) ? row.codes : [];
    const firstCode = asRecord(codes[0]);
    const stockCode = cleanText(firstCode?.stock_code, 12);
    const stockName = cleanText(firstCode?.short_name, 32);
    if (stockCode && !/^\d{6}$/.test(stockCode)) { droppedAnomaly += 1; continue; }

    const fingerprint = `sse:${stockCode ?? ''}:${ts.formatted}:${title.slice(0, 48)}`;
    if (seen.has(fingerprint)) { droppedDuplicate += 1; continue; }
    seen.add(fingerprint);

    if (ts.epochMs > latestEpoch) latestEpoch = ts.epochMs;
    const artCode = cleanText(row.art_code, 48);
    const url = artCode && /^[A-Z0-9]+$/i.test(artCode)
      ? validatePublicHttpsUrl(`https://data.eastmoney.com/notices/detail/${stockCode ?? '000001'}/${artCode}.html`, ['eastmoney.com'])
      : null;
    if (!url) unclearFields.add('部分上交所公告原文链接');

    const columns = Array.isArray(row.columns) ? row.columns : [];
    const colName = cleanText(asRecord(columns[0])?.column_name, 20);

    items.push({
      id: `sse-${artCode ?? fingerprint}`,
      source: 'sse_notice',
      sourceLabel: ['上交所公告', 'SSE Notice'],
      title,
      summary: colName ? `分类：${colName}` : null,
      publishedAtMinute: ts.formatted,
      importance: /异常波动|停牌|重组|业绩|分红|回购|增持|减持/.test(title) ? 'high' : 'normal',
      stockCode,
      stockName,
      tags: [stockCode ? `${stockCode} ${stockName ?? ''}`.trim() : '上交所', ...(colName ? [colName] : [])],
      url,
    });
  }

  return {
    items,
    report: {
      source: 'sse_notice',
      sourceName: ['上交所·交易所公告（东方财富）', 'SSE Disclosures'],
      fetchedAtMinute,
      sourceTimeMinute: latestEpoch > 0 ? formatEpochMinuteCst(latestEpoch) : null,
      rawCount: rows.length,
      validCount: items.length,
      droppedAnomaly,
      droppedInvalid,
      droppedDuplicate,
      unclearFields: [...unclearFields],
    },
  };
}

export function mergeAndDeduplicateFlashes(feeds: { items: FinancialFlashItem[]; report: CleanseReport }[]): FlashFeedResult {
  const seen = new Set<string>();
  const merged: FinancialFlashItem[] = [];
  const reports: CleanseReport[] = [];
  for (const feed of feeds) {
    reports.push(feed.report);
    for (const item of feed.items) {
      const key = `${item.publishedAtMinute}:${item.title.slice(0, 44)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }
  merged.sort((a, b) => b.publishedAtMinute.localeCompare(a.publishedAtMinute));
  return { items: merged, reports };
}

export function formatNumOrUnclear(value: number | null, locale: WealthLocale, decimals = 2): string {
  if (value === null || !Number.isFinite(value)) return unclearLabel(locale);
  return value.toFixed(decimals);
}

export function formatPctOrUnclear(value: number | null, locale: WealthLocale, signed = true): string {
  if (value === null || !Number.isFinite(value)) return unclearLabel(locale);
  const sign = signed && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

export function formatAmountOrUnclear(value: number | null, locale: WealthLocale): string {
  if (value === null || !Number.isFinite(value)) return unclearLabel(locale);
  const abs = Math.abs(value);
  if (locale === 'zh') {
    if (abs >= 1e12) return `${(value / 1e12).toFixed(2)}万亿`;
    if (abs >= 1e8) return `${(value / 1e8).toFixed(2)}亿`;
    if (abs >= 1e4) return `${(value / 1e4).toFixed(2)}万`;
    return value.toFixed(0);
  }
  if (abs >= 1e12) return `${(value / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  return value.toFixed(0);
}

export function formatVolumeHandsOrUnclear(value: number | null, locale: WealthLocale): string {
  if (value === null || !Number.isFinite(value)) return unclearLabel(locale);
  const abs = Math.abs(value);
  if (locale === 'zh') {
    if (abs >= 1e8) return `${(value / 1e8).toFixed(2)}亿手`;
    if (abs >= 1e4) return `${(value / 1e4).toFixed(2)}万手`;
    return `${Math.round(value)}手`;
  }
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M lots`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(1)}K lots`;
  return `${Math.round(value)} lots`;
}

export function buildStockAnalysisDraft(
  quote: StockQuote,
  series: KlineSeries | null,
  intent: 'trend' | 'volume_ma' | 'valuation' | 'custom',
  locale: WealthLocale,
): string {
  const u = unclearLabel(locale);
  const last = series?.candles.at(-1) ?? null;
  const intentPrompt = locale === 'zh'
    ? intent === 'trend'
      ? '请结合以下清洗后的实时行情与 K 线数据，客观拆解当前趋势结构、关键支撑阻力位及短中期风险点（不构成投资建议）。'
      : intent === 'volume_ma'
        ? '请结合成交量、换手率与 MA5/MA10/MA20 均线位置，分析当前量价配合状态与可能的多空分歧。'
        : intent === 'valuation'
          ? '请结合动态市盈率、市净率与市值水平，说明当前估值特征及需要重点关注的财务与公告风险。'
          : '请基于以下结构化行情资料，帮我做一份清晰的研究摘要。'
    : intent === 'trend'
      ? 'Analyze the trend structure, key support/resistance levels, and risk factors using the cleansed market data below (not investment advice).'
      : intent === 'volume_ma'
        ? 'Analyze volume, turnover, and MA5/MA10/MA20 alignment from the data below.'
        : intent === 'valuation'
          ? 'Review valuation multiples (PE/PB), market cap, and key risks from the data below.'
          : 'Summarize the structured quote and chart data below.';

  return [
    intentPrompt,
    '',
    locale === 'zh' ? `【标的】${quote.name}（${quote.code} · ${quote.marketLabel[0]}）` : `[Asset] ${quote.name} (${quote.code} · ${quote.marketLabel[1]})`,
    locale === 'zh'
      ? `【来源与时点】东方财富 · 行情时间：${quote.updatedAtMinute ?? u} · 抓取时间：${quote.report.fetchedAtMinute}`
      : `[Source & Time] Eastmoney · Quote time: ${quote.updatedAtMinute ?? u} · Fetched: ${quote.report.fetchedAtMinute}`,
    locale === 'zh'
      ? `【盘口】现价 ${formatNumOrUnclear(quote.price, locale, quote.decimals)}｜涨跌幅 ${formatPctOrUnclear(quote.changePct, locale)}｜今开 ${formatNumOrUnclear(quote.open, locale, quote.decimals)}｜最高 ${formatNumOrUnclear(quote.high, locale, quote.decimals)}｜最低 ${formatNumOrUnclear(quote.low, locale, quote.decimals)}｜成交额 ${formatAmountOrUnclear(quote.amountCny, locale)}｜换手率 ${formatPctOrUnclear(quote.turnoverPct, locale, false)}`
      : `[Quote] Price ${formatNumOrUnclear(quote.price, locale, quote.decimals)} | Change ${formatPctOrUnclear(quote.changePct, locale)} | Open ${formatNumOrUnclear(quote.open, locale, quote.decimals)} | High ${formatNumOrUnclear(quote.high, locale, quote.decimals)} | Low ${formatNumOrUnclear(quote.low, locale, quote.decimals)} | Turnover ${formatAmountOrUnclear(quote.amountCny, locale)}`,
    locale === 'zh'
      ? `【估值与规模】动态PE ${formatNumOrUnclear(quote.peDynamic, locale)}｜PB ${formatNumOrUnclear(quote.pbRatio, locale)}｜总市值 ${formatAmountOrUnclear(quote.totalMarketCap, locale)}`
      : `[Valuation] PE ${formatNumOrUnclear(quote.peDynamic, locale)} | PB ${formatNumOrUnclear(quote.pbRatio, locale)} | Market Cap ${formatAmountOrUnclear(quote.totalMarketCap, locale)}`,
    last
      ? (locale === 'zh'
        ? `【K线指标（${series?.period}，最新 ${last.time}）】MA5 ${formatNumOrUnclear(last.ma5, locale, quote.decimals)}｜MA10 ${formatNumOrUnclear(last.ma10, locale, quote.decimals)}｜MA20 ${formatNumOrUnclear(last.ma20, locale, quote.decimals)}`
        : `[K-line (${series?.period}, latest ${last.time})] MA5 ${formatNumOrUnclear(last.ma5, locale, quote.decimals)} | MA10 ${formatNumOrUnclear(last.ma10, locale, quote.decimals)} | MA20 ${formatNumOrUnclear(last.ma20, locale, quote.decimals)}`)
      : '',
    locale === 'zh'
      ? `【数据清洗】已剔除异常 ${quote.report.droppedAnomaly + (series?.report.droppedAnomaly ?? 0)} 条、非法 ${quote.report.droppedInvalid + (series?.report.droppedInvalid ?? 0)} 条、重复 ${quote.report.droppedDuplicate + (series?.report.droppedDuplicate ?? 0)} 条；缺失项均标注为「${u}」。`
      : `[Data Cleansing] Dropped anomaly ${quote.report.droppedAnomaly + (series?.report.droppedAnomaly ?? 0)}, invalid ${quote.report.droppedInvalid + (series?.report.droppedInvalid ?? 0)}, duplicate ${quote.report.droppedDuplicate + (series?.report.droppedDuplicate ?? 0)}; missing fields marked "${u}".`,
  ].filter(Boolean).join('\n');
}

export function buildFundAnalysisDraft(fund: FundSnapshot, locale: WealthLocale): string {
  const u = unclearLabel(locale);
  const top3 = fund.holdings.slice(0, 3).map(h => `${h.name}(${formatPctOrUnclear(h.ratioPct, locale, false)})`).join('、');
  return [
    locale === 'zh'
      ? '请对以下天天基金结构化数据做客观体检：拆解收益风险特征、同类排名、费率水平与前十大重仓股集中度（不构成投资建议）。'
      : 'Review this Tiantian Fund structured snapshot: performance, peer rank, fees, and top holdings concentration (not investment advice).',
    '',
    `【基金】${fund.name}（${fund.code} · ${fund.fundType ?? u} · ${fund.riskLevel ?? u}）`,
    `【来源与时点】天天基金 · 净值日期：${fund.navDate ?? u} · 抓取时间：${fund.report.fetchedAtMinute}`,
    `【净值与收益】单位净值 ${formatNumOrUnclear(fund.unitNav, locale, 4)}｜日涨跌 ${formatPctOrUnclear(fund.dailyChangePct, locale)}｜近1月 ${formatPctOrUnclear(fund.return1m, locale)}｜近3月 ${formatPctOrUnclear(fund.return3m, locale)}｜近6月 ${formatPctOrUnclear(fund.return6m, locale)}｜近1年 ${formatPctOrUnclear(fund.return1y, locale)}`,
    `【费率与规模】折后费率 ${fund.discountFeeRate ?? u}（原费率 ${fund.sourceFeeRate ?? u}）｜规模 ${formatAmountOrUnclear(fund.fundSizeCny, locale)}｜基金经理 ${fund.manager ?? u}`,
    `【前三重仓】${top3 || u}`,
  ].join('\n');
}

export function buildFlashAnalysisDraft(item: FinancialFlashItem, locale: WealthLocale): string {
  return [
    locale === 'zh'
      ? '请解读以下财经快讯/交易所公告的核心事实、潜在受益或承压板块，以及仍需核实的后续信息（区分事实与推断，不构成投资建议）：'
      : 'Interpret the core facts, potentially affected sectors, and items requiring verification from the flash/notice below:',
    '',
    `【来源】${item.sourceLabel[locale === 'zh' ? 0 : 1]} · 时间：${item.publishedAtMinute}`,
    `【标题】${item.title}`,
    item.summary ? `【摘要】${item.summary}` : '',
    item.url ? `【链接】${item.url}` : '',
  ].filter(Boolean).join('\n');
}
