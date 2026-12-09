import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { fetch as expoFetch } from 'expo/fetch';
import { MessageSquare, type LucideIcon } from 'lucide-react-native';
import { Input, Page, Sheet, Type, useDesign } from '../design';
import { buildResearchDraft, marketErrorText, marketLimitationText, marketQueryKey, marketDirectReadAllowed, type MarketQuery, type MarketReport } from './core';
import { CompanyResearchPanel } from '../company-research/page';
import { useMarketData } from './use-market-data';
import {
  CRYPTO_ASSETS,
  fetchCryptoBundle,
  fetchGlobalCompanyBundle,
  fetchLiveNewsByTopic,
  matchGlobalCompanies,
  type CryptoBundle,
  type CryptoInterval,
  type CryptoSymbol,
  type GlobalCompanyBundle,
  type GlobalCompanyItem,
  type LiveNewsItem,
  type LiveNewsTopic,
} from './crypto-kline';
import {
  buildStockAnalysisDraft,
  formatAmountOrUnclear,
  formatNumOrUnclear,
  formatPctOrUnclear,
  unclearLabel,
} from '../wealth/cleanse';
import { StockKlineChart } from '../wealth/kline-chart';

const topicNames = {
  monetary_policy: ['货币政策', 'Monetary policy'], earnings: ['财报', 'Earnings'],
  crypto: ['加密资产', 'Crypto'], technology: ['科技', 'Technology'], markets: ['市场', 'Markets'],
} as const;

const CRYPTO_INTERVALS: readonly { id: CryptoInterval; zh: string; en: string }[] = [
  { id: '1m', zh: '1分', en: '1m' },
  { id: '5m', zh: '5分', en: '5m' },
  { id: '15m', zh: '15分', en: '15m' },
  { id: '1h', zh: '1小时', en: '1H' },
  { id: '4h', zh: '4小时', en: '4H' },
  { id: '1d', zh: '日K', en: '1D' },
];

const SCENARIO_AMOUNTS = [1000, 10000, 50000, 100000] as const;
const SCENARIO_MOVES = [-20, -10, -5, 5, 10, 25] as const;

function trendColor(value: number | null, theme: 'warm' | 'light' | 'dark', fallback: string): string {
  if (value === null || value === 0) return fallback;
  if (theme === 'dark') return value > 0 ? '#F06466' : '#34C78E';
  return value > 0 ? '#D9383A' : '#129968';
}

function Button({ label, onPress, selected, disabled = false, primary = false, icon: Icon }: {
  label: string; onPress: () => void; selected?: boolean; disabled?: boolean; primary?: boolean; icon?: LucideIcon;
}) {
  const { colors } = useDesign();
  const color = primary ? colors.onAccent : selected ? colors.accent : colors.ink;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => ({
      minHeight: 48,
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderRadius: 12,
      borderWidth: selected && !primary ? 1 : 0,
      borderColor: selected && !primary ? colors.accent : 'transparent',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: primary ? colors.accent : selected ? colors.accentBg : colors.soft,
      opacity: disabled ? 0.45 : pressed ? 0.65 : 1,
      flexShrink: 1,
    })}>
    {Icon ? <Icon size={16} color={color} strokeWidth={1.7} /> : null}
    <Type size={14} weight={primary || selected ? '600' : '500'} color={color} style={{ flexShrink: 1 }}>{label}</Type>
  </Pressable>;
}

function Group({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>;
}

function Badge({ label, accent = false, tone }: { label: string; accent?: boolean; tone?: 'positive' | 'danger' }) {
  const { colors } = useDesign();
  const bg = tone === 'positive' ? colors.greenBg : accent ? colors.accentBg : colors.soft;
  const fg = tone === 'positive' ? colors.green : tone === 'danger' ? colors.danger : accent ? colors.accent : colors.muted;
  return (
    <View style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7, backgroundColor: bg }}>
      <Type size={11} weight="600" color={fg}>{label}</Type>
    </View>
  );
}

function MetricBox({ label, value, valueColor }: { label: string; value: string; valueColor?: string }) {
  const { colors } = useDesign();
  return (
    <View style={{ minWidth: 112, flexGrow: 1, flexBasis: '30%', padding: 12, borderRadius: 12, backgroundColor: colors.soft, gap: 4 }}>
      <Type size={11} muted>{label}</Type>
      <Type size={14} mono weight="600" color={valueColor} selectable>{value}</Type>
    </View>
  );
}

function timestamp(value: string | null, missing: string) {
  if (!value) return missing;
  return value.includes('T') ? value.replace('T', ' ').replace(/(?:\.\d+)?Z$/, ' UTC') : value;
}

/** Local interactive risk/return & drawdown recovery simulator. */
function RiskScenarioSimulator() {
  const { colors, text, locale } = useDesign();
  const [amount, setAmount] = useState<number>(10000);
  const [movePct, setMovePct] = useState<number>(-10);

  const pnl = (amount * movePct) / 100;
  const endValue = amount + pnl;
  const recoveryPct = movePct < 0 && endValue > 0 ? ((amount / endValue) - 1) * 100 : 0;
  const fmtUsd = (val: number) => new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(val);

  return (
    <View style={{ padding: 20, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <View style={{ gap: 2 }}>
          <Type size={16} weight="600">{text('波动情景与回本测算器', 'Volatility & Drawdown Simulator')}</Type>
          <Type size={12} muted>{text('快速测算不同仓位与涨跌幅下的模拟盈亏与回本涨幅。', 'Estimate simulated PnL and drawdown recovery across moves.')}</Type>
        </View>
        <Badge label={text('交互试算', 'Simulator')} accent />
      </View>

      <View style={{ gap: 8 }}>
        <Type size={12} weight="500" muted>{text('假设仓位（USD）', 'Position size (USD)')}</Type>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SCENARIO_AMOUNTS.map(val => (
            <Pressable
              key={val}
              accessibilityRole="button"
              accessibilityLabel={fmtUsd(val)}
              accessibilityState={{ selected: amount === val }}
              onPress={() => setAmount(val)}
              style={({ pressed }) => ({
                minHeight: 40,
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 10,
                backgroundColor: amount === val ? colors.accentBg : colors.soft,
                borderWidth: amount === val ? 1 : 0,
                borderColor: amount === val ? colors.accent : 'transparent',
                justifyContent: 'center',
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Type size={13} mono weight={amount === val ? '600' : '500'} color={amount === val ? colors.accent : colors.ink}>{fmtUsd(val)}</Type>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={{ gap: 8 }}>
        <Type size={12} weight="500" muted>{text('假设涨跌幅', 'Simulated move')}</Type>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SCENARIO_MOVES.map(pct => {
            const active = movePct === pct;
            return (
              <Pressable
                key={pct}
                accessibilityRole="button"
                accessibilityLabel={`${pct > 0 ? '+' : ''}${pct}%`}
                accessibilityState={{ selected: active }}
                onPress={() => setMovePct(pct)}
                style={({ pressed }) => ({
                  minHeight: 40,
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 10,
                  backgroundColor: active ? colors.accentBg : colors.soft,
                  borderWidth: active ? 1 : 0,
                  borderColor: active ? colors.accent : 'transparent',
                  justifyContent: 'center',
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Type size={13} mono weight={active ? '600' : '500'} color={active ? colors.accent : pct < 0 ? colors.danger : colors.green}>
                  {pct > 0 ? `+${pct}%` : `${pct}%`}
                </Type>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <View style={{ flex: 1, minWidth: 140, padding: 14, borderRadius: 12, backgroundColor: colors.soft, gap: 4 }}>
          <Type size={11} muted>{text('变动后市值', 'Projected value')}</Type>
          <Type size={20} mono weight="600">{fmtUsd(endValue)}</Type>
        </View>
        <View style={{ flex: 1, minWidth: 140, padding: 14, borderRadius: 12, backgroundColor: colors.soft, gap: 4 }}>
          <Type size={11} muted>{text('模拟盈亏', 'Simulated PnL')}</Type>
          <Type size={20} mono weight="600" color={pnl >= 0 ? colors.green : colors.danger}>
            {pnl >= 0 ? `+${fmtUsd(pnl)}` : fmtUsd(pnl)}
          </Type>
        </View>
        <View style={{ flex: 1, minWidth: 140, padding: 14, borderRadius: 12, backgroundColor: colors.soft, gap: 4 }}>
          <Type size={11} muted>{text('回本所需涨幅', 'Gain needed to recover')}</Type>
          <Type size={20} mono weight="600" color={recoveryPct > 0 ? colors.accent : colors.muted}>
            {recoveryPct > 0 ? `+${recoveryPct.toFixed(1)}%` : text('无需回本', 'At or above par')}
          </Type>
        </View>
      </View>
    </View>
  );
}

function ResultRecords({ report }: { report: MarketReport }) {
  const { text, colors } = useDesign();
  const unavailable = text('不清楚', 'Unclear');
  if (report.kind !== 'news') return null;

  return <View style={{ gap: 16 }}>
    <View style={{ gap: 10, backgroundColor: colors.soft, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.line }}>
      <Type size={15} weight="600">{text('当前样本主题', 'Themes in this sample')}</Type>
      <Type size={13} muted>{text(`基于当前 ${report.records.length} 条去重新闻的标题与摘要计数。`, `Counts use titles and summaries from ${report.records.length} deduplicated news items.`)}</Type>
      {report.hotspots.length ? <Group>{report.hotspots.map(item => (
        <View key={item.topic} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
          <Type size={13} weight="500">{text(topicNames[item.topic][0], topicNames[item.topic][1])}</Type>
          <Badge label={String(item.count)} accent />
        </View>
      ))}</Group> : <Type size={13} muted>{text('当前样本没有匹配的主题。', 'No matching themes in this sample.')}</Type>}
    </View>
    {report.records.slice(0, 20).map(record => <View key={record.url} style={{ gap: 8, padding: 18, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Badge label={record.publisher ?? text('财经快讯', 'Market news')} accent />
        <Type size={12} mono muted>{timestamp(record.observedAt, unavailable)}</Type>
      </View>
      <Type size={16} weight="600" selectable>{record.title}</Type>
      {record.summary ? <Type size={14} muted>{record.summary}</Type> : null}
    </View>)}
  </View>;
}

export function MarketDataPage({ active, onAnalyze, conversations = [], historyBusy = false, historyError = false, hasMoreHistory = false, onLoadHistory, signedIn = false, token, initialQuery, initialCompanyQuery, initialCompanyIssuerId, initialCompanyView, initialCompanyAccession }: {
  active: boolean; onAnalyze: (draft: string, conversationId?: string, signal?: AbortSignal) => Promise<boolean>;
  conversations?: { id: string; title: string }[]; historyBusy?: boolean; historyError?: boolean; hasMoreHistory?: boolean;
  onLoadHistory?: (more: boolean) => void; signedIn?: boolean;
  token?: string;
  initialQuery?: MarketQuery;
  initialCompanyQuery?: string;
  initialCompanyIssuerId?: string;
  initialCompanyView?: 'overview' | 'filings';
  initialCompanyAccession?: string;
}) {
  const { text, colors, theme, locale, phone } = useDesign();
  const u = unclearLabel(locale);

  const [query, setQuery] = useState<MarketQuery>(initialQuery ?? { kind: 'crypto', asset: 'BTC' });
  const [companies, setCompanies] = useState(Boolean(initialCompanyQuery || initialCompanyIssuerId || initialCompanyView || initialCompanyAccession));
  const useLegacyCompanyPanel = Boolean(initialCompanyIssuerId || initialCompanyView || initialCompanyAccession);

  // Live Crypto K-line state (Binance primary, OKX fallback)
  const [cryptoSymbol, setCryptoSymbol] = useState<CryptoSymbol>(initialQuery?.kind === 'crypto' ? initialQuery.asset : 'BTC');
  const [cryptoInterval, setCryptoInterval] = useState<CryptoInterval>('15m');
  const [cryptoVisibleCount, setCryptoVisibleCount] = useState<number>(60);
  const [cryptoMa5, setCryptoMa5] = useState(true);
  const [cryptoMa10, setCryptoMa10] = useState(true);
  const [cryptoMa20, setCryptoMa20] = useState(true);
  const [cryptoBundle, setCryptoBundle] = useState<CryptoBundle | null>(null);
  const [cryptoLoading, setCryptoLoading] = useState(false);
  const [cryptoError, setCryptoError] = useState<string | null>(null);
  const [cryptoRefreshTick, setCryptoRefreshTick] = useState(0);

  // Global Company Interactive Search & Live K-line state
  const [companyInput, setCompanyInput] = useState(initialCompanyQuery ?? '');
  const [selectedCompany, setSelectedCompany] = useState<GlobalCompanyItem | null>(() => {
    if (initialCompanyQuery) return matchGlobalCompanies(initialCompanyQuery)[0] ?? null;
    return matchGlobalCompanies('')[0] ?? null;
  });
  const [companyBundle, setCompanyBundle] = useState<GlobalCompanyBundle | null>(null);
  const [companyLoading, setCompanyLoading] = useState(false);
  const [companyError, setCompanyError] = useState<string | null>(null);

  // Quick Scenario expansion state
  const [quickScenarioId, setQuickScenarioId] = useState<'nvidia' | 'apple' | 'macro' | null>(null);

  // Chat Handoff state
  const [handoffError, setHandoffError] = useState(false);
  const [handoffDraft, setHandoffDraft] = useState<string | null>(null);
  const [handoffBusy, setHandoffBusy] = useState(false);
  const handoff = useRef<AbortController | null>(null);
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) { setHandoffDraft(null); setHandoffBusy(false); }
  }
  useEffect(() => {
    if (!active) { handoff.current?.abort(); handoff.current = null; }
    return () => { handoff.current?.abort(); handoff.current = null; };
  }, [active]);

  // News cache hook (kept for news tab & tests)
  const directRead = marketDirectReadAllowed(query, process.env.EXPO_OS);
  const market = useMarketData(query, active && !companies && query.kind === 'news' && directRead, token);
  const loading = market.phase === 'loading';
  const oldResult = Boolean(market.report && (market.stale || market.phase === 'error' || market.phase === 'cancelled'));
  const newsCache = market.report?.kind === 'news' ? market.report.newsCache : undefined;

  // Live 7x24 headlines feed for immediate display when clicking any news topic
  const [liveNews, setLiveNews] = useState<LiveNewsItem[]>([]);
  const [liveNewsLoading, setLiveNewsLoading] = useState(false);
  const [liveNewsError, setLiveNewsError] = useState<string | null>(null);
  const [liveNewsTick, setLiveNewsTick] = useState(0);

  useEffect(() => {
    if (!active || companies || query.kind !== 'news' || market.report) return;
    const topic = query.topic as LiveNewsTopic;
    const ctrl = new AbortController();
    let cancelled = false;
    void Promise.resolve().then(async () => {
      if (cancelled) return;
      setLiveNewsLoading(true);
      setLiveNewsError(null);
      try {
        const items = await fetchLiveNewsByTopic(topic, expoFetch, ctrl.signal);
        if (!cancelled && !ctrl.signal.aborted) setLiveNews(items);
      } catch (err) {
        if (!cancelled && !ctrl.signal.aborted) setLiveNewsError(String((err as Error)?.message ?? 'LOAD_FAILED'));
      } finally {
        if (!cancelled && !ctrl.signal.aborted) setLiveNewsLoading(false);
      }
    });
    return () => { cancelled = true; ctrl.abort(); };
  }, [active, companies, query, market.report, liveNewsTick]);

  // Auto-load Binance / OKX live K-line whenever user selects any crypto coin or interval
  useEffect(() => {
    if (!active || companies || query.kind !== 'crypto') return;
    const ctrl = new AbortController();
    let cancelled = false;
    void Promise.resolve().then(async () => {
      if (cancelled) return;
      setCryptoLoading(true);
      setCryptoError(null);
      try {
        const res = await fetchCryptoBundle(cryptoSymbol, cryptoInterval, expoFetch, ctrl.signal);
        if (!cancelled && !ctrl.signal.aborted) setCryptoBundle(res);
      } catch (err) {
        if (!cancelled && !ctrl.signal.aborted) setCryptoError(String((err as Error)?.message ?? 'LOAD_FAILED'));
      } finally {
        if (!cancelled && !ctrl.signal.aborted) setCryptoLoading(false);
      }
    });
    return () => { cancelled = true; ctrl.abort(); };
  }, [active, companies, query.kind, cryptoSymbol, cryptoInterval, cryptoRefreshTick]);

  // Auto-load selected global company real-time quote + K-line
  useEffect(() => {
    if (!active || !companies || useLegacyCompanyPanel || !selectedCompany) return;
    const ctrl = new AbortController();
    let cancelled = false;
    void Promise.resolve().then(async () => {
      if (cancelled) return;
      setCompanyLoading(true);
      setCompanyError(null);
      try {
        const res = await fetchGlobalCompanyBundle(selectedCompany, expoFetch, ctrl.signal);
        if (!cancelled && !ctrl.signal.aborted) setCompanyBundle(res);
      } catch (err) {
        if (!cancelled && !ctrl.signal.aborted) setCompanyError(String((err as Error)?.message ?? 'LOAD_FAILED'));
      } finally {
        if (!cancelled && !ctrl.signal.aborted) setCompanyLoading(false);
      }
    });
    return () => { cancelled = true; ctrl.abort(); };
  }, [active, companies, useLegacyCompanyPanel, selectedCompany]);

  const choose = (next: MarketQuery) => {
    setCompanies(false);
    if (next.kind === 'crypto') setCryptoSymbol(next.asset);
    if (marketQueryKey(next) === marketQueryKey(query)) return;
    market.cancel();
    setHandoffError(false);
    setQuery(next);
  };

  const openCompanies = (presetQuery?: string) => {
    market.cancel();
    closeHandoff();
    if (presetQuery !== undefined) {
      setCompanyInput(presetQuery);
      const hit = matchGlobalCompanies(presetQuery)[0] ?? null;
      if (hit) setSelectedCompany(hit);
    }
    setCompanies(true);
  };

  const handleCompanySearchSubmit = () => {
    const matches = matchGlobalCompanies(companyInput);
    if (matches.length > 0) setSelectedCompany(matches[0]);
  };

  const closeHandoff = () => { handoff.current?.abort(); handoff.current = null; setHandoffDraft(null); setHandoffBusy(false); setHandoffError(false); };
  const openNewsHandoff = () => {
    if (!market.report?.records.length || loading || !active) return;
    setHandoffError(false);
    setHandoffDraft(buildResearchDraft({ ...market.report, freshness: oldResult ? 'stale' : market.report.freshness }, locale));
  };
  const openCryptoHandoff = () => {
    if (!cryptoBundle || !active) return;
    const t = cryptoBundle.ticker;
    const last = cryptoBundle.series.candles.at(-1);
    const draft = [
      text('请结合以下实时加密货币盘口与 K 线数据，拆解当前趋势、支撑阻力位与波动风险（不构成投资建议）：', 'Analyze this live crypto quote and K-line structure (not investment advice):'),
      `${t.nameZh} (${t.symbol}/USDT) · ${text('行情时间', 'Time')}: ${t.updatedAtMinute}`,
      `${text('现价', 'Price')}: ${formatNumOrUnclear(t.price, locale, t.decimals)} USDT | 24h ${formatPctOrUnclear(t.changePct, locale)} | ${text('24h高', '24h High')}: ${formatNumOrUnclear(t.high24h, locale, t.decimals)} | ${text('24h低', '24h Low')}: ${formatNumOrUnclear(t.low24h, locale, t.decimals)}`,
      last ? `K线(${cryptoInterval}) MA5: ${formatNumOrUnclear(last.ma5, locale, t.decimals)} | MA10: ${formatNumOrUnclear(last.ma10, locale, t.decimals)} | MA20: ${formatNumOrUnclear(last.ma20, locale, t.decimals)}` : '',
    ].filter(Boolean).join('\n');
    setHandoffError(false);
    setHandoffDraft(draft);
  };

  const sendToChat = async (conversationId?: string) => {
    if (!handoffDraft || !active || handoff.current) return;
    const controller = new AbortController(); handoff.current = controller;
    setHandoffBusy(true); setHandoffError(false);
    try {
      const ok = await onAnalyze(handoffDraft, conversationId, controller.signal);
      if (!controller.signal.aborted) { if (ok) setHandoffDraft(null); else setHandoffError(true); }
    } catch { if (!controller.signal.aborted) setHandoffError(true); }
    finally { if (handoff.current === controller) { handoff.current = null; setHandoffBusy(false); } }
  };
  const companyMatches = matchGlobalCompanies(companyInput);

  return <Page
    title={text('市场资料', 'Market research')}
    description={text('实时加密 K 线、全球公司行情与宏观热点一站研究。', 'Live crypto K-lines, global company quotes and macro headlines in one workspace.')}
  >
    {/* Top 3 Research Domain Overview Cards */}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
      <View style={{ flex: 1, minWidth: 200, padding: 14, borderRadius: 16, backgroundColor: !companies && query.kind === 'crypto' ? colors.accentBg : colors.soft, borderWidth: 1, borderColor: !companies && query.kind === 'crypto' ? colors.accent : colors.line, gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Badge label={text('实时K线', 'Live K-line')} accent={!companies && query.kind === 'crypto'} />
          <Type size={11} mono muted>BTC · ETH · SOL</Type>
        </View>
        <Button label={text('加密货币行情', 'Crypto quotes')} selected={!companies && query.kind === 'crypto'} onPress={() => choose({ kind: 'crypto', asset: 'BTC' })} />
        <Type size={12} muted>{text('点击任意币种直达当日多周期高清 K 线', 'Tap any coin for live intraday K-line charts')}</Type>
      </View>

      <View style={{ flex: 1, minWidth: 200, padding: 14, borderRadius: 16, backgroundColor: companies ? colors.accentBg : colors.soft, borderWidth: 1, borderColor: companies ? colors.accent : colors.line, gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Badge label={text('美股 · 港股 · A股', 'US · HK · CN')} accent={companies} />
          <Type size={11} mono muted>NVDA · AAPL</Type>
        </View>
        <Button label={text('全球公司研究', 'Global companies')} selected={companies} onPress={() => openCompanies()} />
        <Type size={12} muted>{text('输入公司名或代码，即时查看股价、估值与K线', 'Search any global company for live quotes & K-lines')}</Type>
      </View>

      <View style={{ flex: 1, minWidth: 200, padding: 14, borderRadius: 16, backgroundColor: !companies && query.kind === 'news' ? colors.accentBg : colors.soft, borderWidth: 1, borderColor: !companies && query.kind === 'news' ? colors.accent : colors.line, gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Badge label={text('宏观与市场', 'Macro & News')} accent={!companies && query.kind === 'news'} />
          <Type size={11} mono muted>{text('热点聚类', 'Themes')}</Type>
        </View>
        <Button label={text('新闻热点', 'News themes')} selected={!companies && query.kind === 'news'} onPress={() => choose({ kind: 'news', topic: 'central_banks' })} />
        <Type size={12} muted>{text('央行货币政策动态、全球市场与科技热点', 'Central bank releases, market & tech themes')}</Type>
      </View>
    </View>

    {/* ==================== TAB 1: GLOBAL COMPANIES ==================== */}
    {companies ? (
      useLegacyCompanyPanel ? (
        <CompanyResearchPanel active={active} onAnalyze={onAnalyze} conversations={conversations} historyBusy={historyBusy} historyError={historyError} hasMoreHistory={hasMoreHistory} onLoadHistory={onLoadHistory} signedIn={signedIn} token={token} initialCompanyQuery={initialCompanyQuery} initialCompanyIssuerId={initialCompanyIssuerId} initialCompanyView={initialCompanyView} initialCompanyAccession={initialCompanyAccession} />
      ) : (
        <View style={{ gap: 18 }}>
          <View style={{ padding: 18, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, gap: 14 }}>
            <View style={{ flexDirection: phone ? 'column' : 'row', gap: 10, alignItems: phone ? 'stretch' : 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <Input
                  label={text('搜索全球上市公司（名称或代码）', 'Search global companies (name or ticker)')}
                  value={companyInput}
                  onChangeText={setCompanyInput}
                  onSubmitEditing={handleCompanySearchSubmit}
                  placeholder={text('例如：英伟达、Apple、特斯拉、腾讯、茅台、NVDA', 'e.g. NVIDIA, Apple, Tesla, Tencent, NVDA')}
                />
              </View>
              <Button primary label={text('搜索公司', 'Search')} onPress={handleCompanySearchSubmit} />
            </View>

            <View style={{ gap: 8 }}>
              <Type size={12} muted>{text(`匹配公司（${companyMatches.length} 家，点击切换查看实时行情与 K 线）`, `Matching companies (${companyMatches.length}, tap to view)`)}</Type>
              {companyMatches.length ? (
                <Group>
                  {companyMatches.map(item => (
                    <Button
                      key={item.secid}
                      label={`${text(item.nameZh, item.nameEn)} · ${item.ticker}`}
                      selected={selectedCompany?.secid === item.secid}
                      onPress={() => setSelectedCompany(item)}
                    />
                  ))}
                </Group>
              ) : (
                <Type size={13} muted>{text('未匹配到该公司，请尝试输入常用英文/中文名或代码（如 Apple、NVDA、腾讯、茅台）。', 'No match found. Try Apple, NVDA, Tencent, or Moutai.')}</Type>
              )}
            </View>
          </View>

          {companyLoading && !companyBundle ? (
            <View style={{ padding: 32, borderRadius: 18, backgroundColor: colors.soft, alignItems: 'center', gap: 10 }}>
              <ActivityIndicator color={colors.accent} />
              <Type size={13} muted>{text('正在加载公司实时行情与 K 线…', 'Loading company quote and K-line...')}</Type>
            </View>
          ) : companyError && !companyBundle ? (
            <View style={{ padding: 20, borderRadius: 16, backgroundColor: colors.soft, gap: 10 }}>
              <Type weight="600" color={colors.danger}>{text('公司行情读取失败', 'Failed to load company quote')}</Type>
              <Button label={text('重试', 'Retry')} onPress={() => selectedCompany && setSelectedCompany({ ...selectedCompany })} />
            </View>
          ) : companyBundle ? (
            <View style={{ gap: 16 }}>
              <View style={{ padding: 20, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, gap: 14 }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                  <View style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                      <Type size={22} weight="600">{text(companyBundle.company.nameZh, companyBundle.company.nameEn)}</Type>
                      <Badge label={companyBundle.company.ticker} accent />
                      <Badge label={text(companyBundle.company.sectorZh, companyBundle.company.sectorEn)} />
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
                      <Type size={34} mono weight="600" color={trendColor(companyBundle.quote.changePct, theme, colors.ink)} selectable>
                        {formatNumOrUnclear(companyBundle.quote.price, locale, companyBundle.quote.decimals)}
                      </Type>
                      <Type size={15} mono weight="600" color={trendColor(companyBundle.quote.changePct, theme, colors.muted)}>
                        {formatPctOrUnclear(companyBundle.quote.changePct, locale)}
                      </Type>
                      <Type size={12} mono muted>{text('时间：', 'Time: ')}{companyBundle.quote.updatedAtMinute ?? u}</Type>
                    </View>
                  </View>
                  <Button
                    primary
                    icon={MessageSquare}
                    label={text('用于对话', 'Use in chat')}
                    onPress={() => {
                      setHandoffError(false);
                      setHandoffDraft(buildStockAnalysisDraft(companyBundle.quote, companyBundle.series, 'valuation', locale));
                    }}
                  />
                </View>

                <View style={{ flexDirection: phone ? 'column' : 'row', gap: 16, alignItems: 'stretch' }}>
                  <View style={{ flex: phone ? undefined : 1.5, minWidth: 0 }}>
                    <StockKlineChart series={companyBundle.series} visibleCount={60} showMa5 showMa10 showMa20 />
                  </View>
                  <View style={{ flex: phone ? undefined : 1, minWidth: 0, gap: 8 }}>
                    <Type size={14} weight="600">{text('核心盘口与估值指标', 'Quote & Valuation')}</Type>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      <MetricBox label={text('今开', 'Open')} value={formatNumOrUnclear(companyBundle.quote.open, locale, companyBundle.quote.decimals)} />
                      <MetricBox label={text('昨收', 'Prev Close')} value={formatNumOrUnclear(companyBundle.quote.preClose, locale, companyBundle.quote.decimals)} />
                      <MetricBox label={text('最高', 'High')} value={formatNumOrUnclear(companyBundle.quote.high, locale, companyBundle.quote.decimals)} />
                      <MetricBox label={text('最低', 'Low')} value={formatNumOrUnclear(companyBundle.quote.low, locale, companyBundle.quote.decimals)} />
                      <MetricBox label={text('成交额', 'Turnover')} value={formatAmountOrUnclear(companyBundle.quote.amountCny, locale)} />
                      <MetricBox label={text('总市值', 'Market Cap')} value={formatAmountOrUnclear(companyBundle.quote.totalMarketCap, locale)} />
                      <MetricBox label={text('动态市盈率', 'PE (Dyn)')} value={formatNumOrUnclear(companyBundle.quote.peDynamic, locale)} />
                      <MetricBox label={text('市净率', 'PB')} value={formatNumOrUnclear(companyBundle.quote.pbRatio, locale)} />
                    </View>
                  </View>
                </View>
              </View>
            </View>
          ) : null}
        </View>
      )
    ) : query.kind === 'crypto' ? (
      /* ==================== TAB 2: LIVE CRYPTO K-LINE (BINANCE / OKX) ==================== */
      <View style={{ gap: 18 }}>
        {/* Coin Selector Cards - tap any coin to load its intraday K-line immediately */}
        <View style={{ gap: 12, padding: 18, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <Type size={16} weight="600">{text('选择加密货币（点击直达当日 K 线）', 'Select cryptocurrency (tap for live K-line)')}</Type>
            <Button label={cryptoLoading ? text('刷新中…', 'Refreshing…') : text('刷新 K 线', 'Refresh')} disabled={cryptoLoading} onPress={() => setCryptoRefreshTick(t => t + 1)} />
          </View>
          <Group>
            {CRYPTO_ASSETS.map(item => (
              <Button
                key={item.symbol}
                label={`${item.symbol} · ${text(item.zh, item.en)}`}
                selected={cryptoSymbol === item.symbol}
                onPress={() => setCryptoSymbol(item.symbol)}
              />
            ))}
          </Group>
        </View>

        {/* Live Crypto Quote + Multi-interval Candlestick Chart */}
        {cryptoLoading && !cryptoBundle ? (
          <View style={{ padding: 36, borderRadius: 18, backgroundColor: colors.soft, alignItems: 'center', gap: 10 }}>
            <ActivityIndicator color={colors.accent} />
            <Type size={13} muted>{text(`正在加载 ${cryptoSymbol}/USDT 当日实时 K 线…`, `Loading ${cryptoSymbol}/USDT live K-line...`)}</Type>
          </View>
        ) : cryptoError && !cryptoBundle ? (
          <View style={{ padding: 20, borderRadius: 16, backgroundColor: colors.soft, gap: 10 }}>
            <Type weight="600" color={colors.danger}>{text('实时行情加载失败，请重试', 'Failed to load live crypto K-line')}</Type>
            <Button primary label={text('重新加载', 'Retry')} onPress={() => setCryptoRefreshTick(t => t + 1)} />
          </View>
        ) : cryptoBundle ? (
          <View style={{ gap: 16 }}>
            <View style={{ padding: 20, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, gap: 14 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <View style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Type size={22} weight="600">{text(cryptoBundle.ticker.nameZh, cryptoBundle.ticker.nameEn)}</Type>
                    <Badge label={`${cryptoBundle.ticker.symbol} / USDT`} accent />
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
                    <Type size={34} mono weight="600" color={trendColor(cryptoBundle.ticker.changePct, theme, colors.ink)} selectable>
                      ${formatNumOrUnclear(cryptoBundle.ticker.price, locale, cryptoBundle.ticker.decimals)}
                    </Type>
                    <Badge
                      label={`24h ${formatPctOrUnclear(cryptoBundle.ticker.changePct, locale)}`}
                      tone={cryptoBundle.ticker.changePct !== null && cryptoBundle.ticker.changePct >= 0 ? 'positive' : 'danger'}
                    />
                    <Type size={12} mono muted>{text('更新：', 'Updated: ')}{cryptoBundle.ticker.updatedAtMinute}</Type>
                  </View>
                </View>
                <Button primary icon={MessageSquare} label={text('用于对话', 'Use in chat')} onPress={openCryptoHandoff} />
              </View>

              {/* K-line Interval & MA Controls */}
              <View style={{ gap: 10 }}>
                <Group>
                  {CRYPTO_INTERVALS.map(opt => (
                    <Button
                      key={opt.id}
                      label={text(opt.zh, opt.en)}
                      selected={cryptoInterval === opt.id}
                      onPress={() => setCryptoInterval(opt.id)}
                    />
                  ))}
                </Group>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                  <Group>
                    <Button label="MA5" selected={cryptoMa5} onPress={() => setCryptoMa5(v => !v)} />
                    <Button label="MA10" selected={cryptoMa10} onPress={() => setCryptoMa10(v => !v)} />
                    <Button label="MA20" selected={cryptoMa20} onPress={() => setCryptoMa20(v => !v)} />
                  </Group>
                  <Group>
                    {([30, 60, 90] as const).map(cnt => (
                      <Button key={cnt} label={text(`${cnt}根`, `${cnt} bars`)} selected={cryptoVisibleCount === cnt} onPress={() => setCryptoVisibleCount(cnt)} />
                    ))}
                  </Group>
                </View>
              </View>

              {/* High-res SVG K-line + Side 24h Metrics */}
              <View style={{ flexDirection: phone ? 'column' : 'row', gap: 16, alignItems: 'stretch' }}>
                <View style={{ flex: phone ? undefined : 1.55, minWidth: 0 }}>
                  {cryptoLoading ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 8 }}>
                      <ActivityIndicator size="small" color={colors.accent} />
                      <Type size={12} muted>{text('正在切换 K 线周期…', 'Updating K-line...')}</Type>
                    </View>
                  ) : null}
                  <StockKlineChart
                    series={cryptoBundle.series}
                    visibleCount={cryptoVisibleCount}
                    showMa5={cryptoMa5}
                    showMa10={cryptoMa10}
                    showMa20={cryptoMa20}
                  />
                </View>

                <View style={{ flex: phone ? undefined : 1, minWidth: 0, gap: 10 }}>
                  <Type size={14} weight="600">{text('24 小时核心盘口', '24h Market Stats')}</Type>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <MetricBox label={text('24h 最高', '24h High')} value={formatNumOrUnclear(cryptoBundle.ticker.high24h, locale, cryptoBundle.ticker.decimals)} valueColor={trendColor(1, theme, colors.ink)} />
                    <MetricBox label={text('24h 最低', '24h Low')} value={formatNumOrUnclear(cryptoBundle.ticker.low24h, locale, cryptoBundle.ticker.decimals)} valueColor={trendColor(-1, theme, colors.ink)} />
                    <MetricBox label={text('24h 开盘', '24h Open')} value={formatNumOrUnclear(cryptoBundle.ticker.open24h, locale, cryptoBundle.ticker.decimals)} />
                    <MetricBox label={text('24h 涨跌额', '24h Change')} value={formatNumOrUnclear(cryptoBundle.ticker.change, locale, cryptoBundle.ticker.decimals)} valueColor={trendColor(cryptoBundle.ticker.change, theme, colors.ink)} />
                    <MetricBox label={text(`24h 成交量(${cryptoBundle.ticker.symbol})`, `24h Vol (${cryptoBundle.ticker.symbol})`)} value={formatAmountOrUnclear(cryptoBundle.ticker.volume24h, locale)} />
                    <MetricBox label={text('24h 成交额(USDT)', '24h Turnover')} value={formatAmountOrUnclear(cryptoBundle.ticker.quoteVolume24h, locale)} />
                  </View>
                </View>
              </View>
            </View>
          </View>
        ) : null}

        {/* Quick Research Scenarios (All 3 interactive & expandable) */}
        <View style={{ gap: 12, padding: 20, borderRadius: 18, backgroundColor: colors.soft, borderWidth: 1, borderColor: colors.line }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <Type size={16} weight="600">{text('快捷研究场景', 'Quick research workflows')}</Type>
            <Badge label={text('点击展开详情', 'Tap for details')} accent />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={text('查看 NVIDIA 全球公司财报', 'Research NVIDIA financials')}
              onPress={() => setQuickScenarioId(curr => curr === 'nvidia' ? null : 'nvidia')}
              style={({ pressed }) => ({ flex: 1, minWidth: 200, padding: 14, borderRadius: 14, backgroundColor: quickScenarioId === 'nvidia' ? colors.accentBg : colors.surface, borderWidth: 1, borderColor: quickScenarioId === 'nvidia' ? colors.accent : colors.line, gap: 6, opacity: pressed ? 0.72 : 1 })}
            >
              <Badge label={text('公司研究', 'Company')} accent />
              <Type size={14} weight="600">{text('NVIDIA · 英伟达财报速查', 'NVIDIA · Financials & filings')}</Type>
              <Type size={12} muted>{text('点击展开核心财务指标并一键直达行情', 'Tap to inspect key metrics & live chart')}</Type>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={text('查看 Apple 全球公司财报', 'Research Apple financials')}
              onPress={() => setQuickScenarioId(curr => curr === 'apple' ? null : 'apple')}
              style={({ pressed }) => ({ flex: 1, minWidth: 200, padding: 14, borderRadius: 14, backgroundColor: quickScenarioId === 'apple' ? colors.accentBg : colors.surface, borderWidth: 1, borderColor: quickScenarioId === 'apple' ? colors.accent : colors.line, gap: 6, opacity: pressed ? 0.72 : 1 })}
            >
              <Badge label={text('公司研究', 'Company')} accent />
              <Type size={14} weight="600">{text('Apple · 苹果核心财报', 'Apple · Financial highlights')}</Type>
              <Type size={12} muted>{text('点击展开业务结构与估值关注重点', 'Tap to inspect revenue mix & valuation')}</Type>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={text('展开美联储与欧洲央行宏观政策追踪', 'Expand Fed & ECB macro tracking')}
              onPress={() => setQuickScenarioId(curr => curr === 'macro' ? null : 'macro')}
              style={({ pressed }) => ({ flex: 1, minWidth: 200, padding: 14, borderRadius: 14, backgroundColor: quickScenarioId === 'macro' ? colors.accentBg : colors.surface, borderWidth: 1, borderColor: quickScenarioId === 'macro' ? colors.accent : colors.line, gap: 6, opacity: pressed ? 0.72 : 1 })}
            >
              <Badge label={text('宏观政策', 'Macro')} accent={quickScenarioId === 'macro'} />
              <Type size={14} weight="600">{text('美联储 / 欧洲央行最新动态', 'Fed & ECB policy tracker')}</Type>
              <Type size={12} muted>{text('点击展开利率、通胀与流动性核心关注点', 'Tap to expand rates, inflation & liquidity brief')}</Type>
            </Pressable>
          </View>

          {quickScenarioId ? (
            <View style={{ padding: 16, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.accent, gap: 12 }}>
              <Type size={15} weight="600">
                {quickScenarioId === 'nvidia'
                  ? text('NVIDIA Corp.（NVDA）研究要点', 'NVIDIA Corp. (NVDA) Research Brief')
                  : quickScenarioId === 'apple'
                    ? text('Apple Inc.（AAPL）研究要点', 'Apple Inc. (AAPL) Research Brief')
                    : text('宏观政策追踪（美联储 FOMC & 欧洲央行 ECB）', 'Macro Policy Tracker (Fed FOMC & ECB)')}
              </Type>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {quickScenarioId === 'macro' ? (
                  <>
                    <MetricBox label={text('利率路径', 'Rate Path')} value={text('关注联邦基金利率点阵图与欧央行存款机制利率', 'Track Fed dot plot & ECB deposit facility rate')} />
                    <MetricBox label={text('核心通胀', 'Core Inflation')} value={text('追踪美国核心 PCE / CPI 与欧元区调和 CPI', 'Track US Core PCE/CPI & Eurozone HICP')} />
                    <MetricBox label={text('就业与流动性', 'Labor & Liquidity')} value={text('非农新增就业、失业率与缩表(QT)节奏', 'Non-farm payrolls, unemployment & QT pace')} />
                  </>
                ) : (
                  <>
                    <MetricBox label={text('核心财务维度', 'Core metrics')} value={text('营收 · 净利润 · 经营现金流 · 总资产 · 总负债', 'Revenue · Net income · Cash flow · Assets')} />
                    <MetricBox
                      label={text('重点关注方向', 'Focus areas')}
                      value={quickScenarioId === 'nvidia'
                        ? text('数据中心收入占比、毛利率变动、大客户集中度与产能周期', 'Data Center mix, gross margin, customer concentration')
                        : text('硬件与服务业务结构、毛利率、回购分红现金流及地区营收', 'Product vs Services mix, gross margin & buybacks')}
                    />
                  </>
                )}
              </View>
              <Group>
                {quickScenarioId === 'macro' ? (
                  <Button primary label={text('进入新闻热点查看央行动态', 'Open Central Bank News')} onPress={() => { setQuickScenarioId(null); choose({ kind: 'news', topic: 'central_banks' }); }} />
                ) : (
                  <Button primary label={text('查看实时股价与 K 线', 'View Live Quote & K-line')} onPress={() => openCompanies(quickScenarioId === 'nvidia' ? 'NVIDIA' : 'Apple')} />
                )}
                <Button
                  icon={MessageSquare}
                  label={text('带入小Q深度提问', 'Ask Q in chat')}
                  onPress={() => {
                    setHandoffError(false);
                    setHandoffDraft(
                      quickScenarioId === 'macro'
                        ? text('请帮我梳理近期美联储与欧洲央行的核心货币政策立场、通胀与就业数据走势，以及对美债收益率和风险资产的潜在影响。', 'Summarize recent Fed and ECB monetary policy stances, inflation/labor trends, and market implications.')
                        : quickScenarioId === 'nvidia'
                          ? text('请帮我拆解英伟达（NVDA）的核心业务结构、数据中心增长逻辑、毛利率变化与主要竞争风险。', 'Analyze NVIDIA (NVDA) revenue mix, data center growth, margins and key risks.')
                          : text('请帮我拆解苹果（AAPL）的硬件与服务业务结构、毛利率表现、现金流回购策略及主要风险。', 'Analyze Apple (AAPL) product/services mix, margins, capital return and key risks.'),
                    );
                  }}
                />
              </Group>
            </View>
          ) : null}
        </View>

        <RiskScenarioSimulator />
      </View>
    ) : (
      /* ==================== TAB 3: NEWS THEMES (NO QUERY PANEL / NO SOURCE LABELS) ==================== */
      <View style={{ gap: 18 }}>
        <View style={{ gap: 14, padding: 20, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <Type size={16} weight="600">{text('选择热点主题', 'Choose a topic')}</Type>
            <Button
              label={loading || liveNewsLoading ? text('正在刷新…', 'Refreshing…') : text('刷新热点', 'Refresh news')}
              disabled={!active || loading || liveNewsLoading || market.coolingDown}
              onPress={() => {
                market.run();
                setLiveNewsTick(t => t + 1);
              }}
            />
          </View>
          <Group>
            {([['central_banks', '央行动态', 'Central banks'], ['fed', '美联储', 'Federal Reserve'], ['markets', '金融市场', 'Markets'], ['crypto', '加密资产', 'Crypto'], ['technology', '科技', 'Technology']] as const).map(([topic, zh, en]) => (
              <Button key={topic} label={text(zh, en)} selected={query.kind === 'news' && query.topic === topic} onPress={() => choose({ kind: 'news', topic })} />
            ))}
          </Group>
          {(loading || liveNewsLoading) && !market.report && !liveNews.length ? (
            <View style={{ paddingVertical: 20, alignItems: 'center', gap: 8 }}>
              <ActivityIndicator color={colors.accent} />
              <Type size={13} muted>{text('正在加载该主题最新热点…', 'Loading latest headlines for this topic...')}</Type>
            </View>
          ) : null}
          {!market.report && !liveNews.length && liveNewsError ? <Type size={14} color={colors.danger}>{text('热点暂时加载失败，请点击刷新热点重试。', 'Unable to load headlines. Tap Refresh news to retry.')}</Type> : null}
          {market.phase === 'error' && !liveNews.length ? <Type size={14} color={colors.danger}>{marketErrorText(market.error, locale)}</Type> : null}
        </View>

        {market.report ? <View style={{ gap: 18 }}>
          <View style={{ gap: 12, padding: 18, borderRadius: 16, backgroundColor: colors.soft, borderLeftWidth: 4, borderLeftColor: oldResult ? colors.muted : colors.accent }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <Type size={16} weight="600">{newsCache?.status === 'unavailable' ? text('暂无可用新闻缓存', 'No available news cache') : newsCache?.status === 'partial' ? text('已取得部分热点', 'Partial headlines loaded') : oldResult ? text('旧结果 · 未更新', 'Previous result · not updated') : text('最新热点已就绪', 'Headlines ready')}</Type>
              <Button primary icon={MessageSquare} label={text('用于对话', 'Use in chat')} disabled={!active || loading || market.report.records.length === 0} onPress={openNewsHandoff} />
            </View>
            <Type size={12} mono muted>{text('更新时间：', 'Updated: ')}{timestamp(market.report.fetchedAt, u)} · {text(`共 ${market.report.records.length} 条`, `${market.report.records.length} items`)}</Type>
          </View>

          {!market.report.records.length ? (
            <View style={{ padding: 18, borderRadius: 14, backgroundColor: colors.soft }}>
              <Type muted>{text('当前暂无可展示的热点记录，可稍后点击刷新热点。', 'No headlines available yet. Tap Refresh news later.')}</Type>
            </View>
          ) : (
            <ResultRecords report={market.report} />
          )}

          <View style={{ gap: 6, padding: 12, borderRadius: 12, backgroundColor: colors.soft }}>
            {market.report.limitations.map(item => <Type key={item} size={12} muted>• {marketLimitationText(item, locale)}</Type>)}
          </View>
        </View> : liveNews.length ? (
          <View style={{ gap: 14 }}>
            <View style={{ gap: 10, padding: 16, borderRadius: 16, backgroundColor: colors.soft, borderLeftWidth: 4, borderLeftColor: colors.accent }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <Type size={15} weight="600">{text(`实时热点（共 ${liveNews.length} 条）`, `Live headlines (${liveNews.length} items)`)}</Type>
                <Button
                  primary
                  icon={MessageSquare}
                  label={text('用于对话', 'Use in chat')}
                  onPress={() => {
                    setHandoffError(false);
                    setHandoffDraft([
                      text('请帮我梳理以下最新财经热点的核心主线、关联板块与潜在风险（区分事实与推断，不构成投资建议）：', 'Summarize the key themes, affected sectors and risks from these live headlines:'),
                      '',
                      ...liveNews.slice(0, 8).map(item => `[${item.publishedAtMinute}] ${item.title}`),
                    ].join('\n'));
                  }}
                />
              </View>
            </View>
            {liveNews.map(item => (
              <View key={item.id} style={{ gap: 8, padding: 18, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <Badge label={item.tag} accent />
                  <Type size={12} mono muted>{item.publishedAtMinute}</Type>
                </View>
                <Type size={15} weight="600" selectable>{item.title}</Type>
                {item.summary ? <Type size={13} muted selectable>{item.summary}</Type> : null}
              </View>
            ))}
          </View>
        ) : null}
      </View>
    )}

    <Sheet visible={active && Boolean(handoffDraft)} title={text('选择对话', 'Choose a chat')} onClose={closeHandoff}>
      <Type muted>{text('资料会填入草稿，不会自动发送，也不会覆盖已有草稿。', 'Material fills the draft; nothing is sent automatically and existing drafts are preserved.')}</Type>
      <Button primary icon={MessageSquare} label={handoffBusy ? text('正在准备草稿…', 'Preparing draft…') : text('新建小Q对话', 'New chat with Q')} disabled={handoffBusy || historyBusy} onPress={() => void sendToChat()} />
      <Type weight="600">{text('历史对话', 'Existing chats')}</Type>
      {!signedIn ? <Type muted>{text('登录后可选择历史对话；也可先新建对话。', 'Sign in to use chat history, or start a new chat.')}</Type> : null}
      {historyBusy ? <Type muted>{text('正在读取历史对话…', 'Loading chat history…')}</Type> : null}
      {historyError ? <><Type color={colors.danger}>{text('历史对话暂时无法读取。', 'Chat history could not be loaded.')}</Type><Button label={text('重新读取', 'Retry history')} disabled={handoffBusy || historyBusy} onPress={() => onLoadHistory?.(false)} /></> : null}
      {conversations.map(item => <Button key={item.id} label={item.title} disabled={handoffBusy || historyBusy} onPress={() => void sendToChat(item.id)} />)}
      {signedIn && !historyBusy && !historyError && !conversations.length ? <Type muted>{text('暂无可用的普通 AI 对话；本地记录和插件对话不在此列。', 'No ordinary AI chats available. Local records and plugin chats are excluded.')}</Type> : null}
      {hasMoreHistory ? <Button label={text('加载更多对话', 'Load more chats')} disabled={handoffBusy || historyBusy} onPress={() => onLoadHistory?.(true)} /> : null}
      {handoffError ? <Type color={colors.danger}>{text('未能带入资料。请先处理未发送的草稿或进行中的对话；也可重新读取历史后再试。', 'Could not prepare the draft. Finish any ongoing chat or unsent draft, or reload history and retry.')}</Type> : null}
    </Sheet>
  </Page>;
}
