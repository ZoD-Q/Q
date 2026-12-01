import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { ExternalLink, MessageSquare, type LucideIcon } from 'lucide-react-native';
import { Page, Row, Sheet, Type, useDesign } from '../design';
import { buildResearchDraft, marketErrorText, marketLimitationText, marketQueryKey, marketDirectReadAllowed, marketOfficialPage, type MarketQuery, type MarketReport } from './core';
import { CompanyResearchPanel } from '../company-research/page';
import { useMarketData } from './use-market-data';

type Outbound = { title: string; url: string };
const externalProviders = [
  { name: ['金十数据', 'Jin10'], url: 'https://mcp.jin10.com/app/doc.html' },
  { name: ['同花顺', 'Tonghuashun'], url: 'https://www.10jqka.com.cn/' },
  { name: ['同花顺 iFinD', 'iFinD'], url: 'https://ftwc.51ifind.com/gwstatic/static/ds_web/quantapi-web/download.html' },
  { name: ['Alpaca', 'Alpaca'], url: 'https://docs.alpaca.markets/us/docs/about-market-data-api' },
  { name: ['Massive', 'Massive'], url: 'https://massive.com/docs' },
] as const;
const topicNames = {
  monetary_policy: ['货币政策', 'Monetary policy'], earnings: ['财报', 'Earnings'],
  crypto: ['加密资产', 'Crypto'], technology: ['科技', 'Technology'], markets: ['市场', 'Markets'],
} as const;
const cryptoMeta = {
  BTC: { zh: '比特币', en: 'Bitcoin', feed: 'BTC / USD', network: 'Ethereum · Chainlink' },
  ETH: { zh: '以太坊', en: 'Ethereum', feed: 'ETH / USD', network: 'Ethereum · Chainlink' },
  SOL: { zh: '索拉纳', en: 'Solana', feed: 'SOL / USD', network: 'Ethereum · Chainlink' },
} as const;

const SCENARIO_AMOUNTS = [1000, 10000, 50000, 100000] as const;
const SCENARIO_MOVES = [-20, -10, -5, 5, 10, 25] as const;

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

function MetaCell({ label, value }: { label: string; value: string }) {
  const { colors } = useDesign();
  return (
    <View style={{ minWidth: 140, flexGrow: 1, flexBasis: '45%', padding: 12, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, gap: 3 }}>
      <Type size={11} muted>{label}</Type>
      <Type size={13} weight="500" selectable>{value}</Type>
    </View>
  );
}

function timestamp(value: string | null, missing: string) {
  if (!value) return missing;
  return value.includes('T') ? value.replace('T', ' ').replace(/(?:\.\d+)?Z$/, ' UTC') : value;
}

function publicHost(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.hostname : null;
  } catch { return null; }
}

function TrajectoryBars({ samples, formatPrice }: { samples: { priceUsd: number; asOf: string }[]; formatPrice: (value: number) => string }) {
  const { colors, text } = useDesign();
  if (samples.length < 2) return null;
  const prices = samples.map(s => s.priceUsd);
  const max = Math.max(...prices);
  const min = Math.min(...prices);
  const span = Math.max(max - min, max * 0.001, 1e-6);
  const rising = samples[samples.length - 1].priceUsd >= samples[0].priceUsd;
  const barColor = rising ? colors.accent : colors.muted;

  return (
    <View style={{ padding: 14, borderRadius: 14, backgroundColor: colors.soft, gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <Type size={12} weight="600">{text('采样区间走势图', 'Sampled Trajectory')}</Type>
        <Type size={11} mono muted>
          {text('区间低 ', 'Low ')}{formatPrice(min)} · {text('高 ', 'High ')}{formatPrice(max)}
        </Type>
      </View>
      <View style={{ height: 76, flexDirection: 'row', alignItems: 'flex-end', gap: 4, paddingTop: 8 }}>
        {samples.map((sample, index) => {
          const pct = (sample.priceUsd - min) / span;
          const height = Math.max(10, Math.round(10 + pct * 58));
          const isLatest = index === samples.length - 1;
          return (
            <View key={`${sample.asOf}-${index}`} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
              <View style={{
                width: '100%',
                maxWidth: 26,
                height,
                borderRadius: 4,
                backgroundColor: isLatest ? colors.accent : barColor,
                opacity: isLatest ? 1 : 0.45 + (index / samples.length) * 0.4,
              }} />
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Type size={11} mono muted>{samples[0].asOf.slice(0, 16).replace('T', ' ')}</Type>
        <Type size={11} mono muted>{samples[samples.length - 1].asOf.slice(0, 16).replace('T', ' ')}</Type>
      </View>
    </View>
  );
}

/** Local interactive risk/return & drawdown recovery simulator (no network request). */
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
          <Type size={12} muted>{text('本地交互工具：快速测算不同仓位与涨跌幅下的损益与回本难度，不触发网络请求。', 'Local interactive tool to estimate PnL and drawdown recovery without network requests.')}</Type>
        </View>
        <Badge label={text('本地试算', 'Local tool')} accent />
      </View>

      <View style={{ gap: 8 }}>
        <Type size={12} weight="500" muted>{text('假设研究仓位（USD）', 'Hypothetical position (USD)')}</Type>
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
        <Type size={12} weight="500" muted>{text('假设区间涨跌幅', 'Hypothetical price move')}</Type>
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

function ResultRecords({ report, preview }: { report: MarketReport; preview: (link: Outbound) => void }) {
  const { text, colors, locale } = useDesign();
  const unavailable = text('未提供', 'Not provided');
  const number = (value: number | null, currency = false) => value === null ? unavailable : new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US', currency ? { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: Math.abs(value) < 1 ? 6 : 2 } : { maximumFractionDigits: 2 }).format(value);

  if (report.kind === 'crypto') return <View style={{ gap: 18 }}>
    {report.records.slice(0, 20).map(record => {
      const pair = cryptoMeta[record.symbol as keyof typeof cryptoMeta];
      return <View key={record.id} style={{ gap: 16, padding: 20, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Type size={19} weight="600">{record.name} · {record.symbol}</Type>
            {pair ? <Badge label={text(pair.zh, pair.en)} accent /> : null}
            <Badge label="Chainlink Feed" />
          </View>
          {record.windowChangePct !== null && record.windowSpanHours !== null ? (
            <Badge
              label={`${record.windowChangePct > 0 ? '+' : ''}${number(record.windowChangePct)}% · ${text(`近 ${record.windowSpanHours}h`, `${record.windowSpanHours}h`)}`}
              tone={record.windowChangePct > 0 ? 'positive' : record.windowChangePct < 0 ? 'danger' : undefined}
            />
          ) : null}
        </View>

        <View style={{ gap: 4 }}>
          <Type size={36} mono weight="600" selectable>{number(record.priceUsd, true)}</Type>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <Type size={12} muted>{text('报价币种：USD（美元）', 'Quote currency: USD')}</Type>
            <Type size={12} mono muted>{text('源方更新时间：', 'Provider quote time: ')}{timestamp(record.asOf, unavailable)}</Type>
          </View>
        </View>

        {record.windowChangePct !== null && record.windowSpanHours !== null ? <View style={{ gap: 4, padding: 12, borderRadius: 12, backgroundColor: colors.soft }}>
          <Type size={12} muted>{text(`近 ${record.windowSpanHours} 小时参考变化（按轮次采样跨度计算）`, `Reference change over the last ${record.windowSpanHours} hours (sampled round span)`)}</Type>
          <Type size={17} mono weight="600" selectable color={record.windowChangePct > 0 ? colors.green : record.windowChangePct < 0 ? colors.danger : undefined}>{record.windowChangePct > 0 ? '+' : ''}{number(record.windowChangePct)}%</Type>
        </View> : null}

        {record.samples.length > 1 ? <>
          <TrajectoryBars samples={record.samples} formatPrice={val => number(val, true)} />
          <View style={{ gap: 8 }}>
            <Type size={13} weight="600" muted>{text(`轮次采样轨迹（${record.samples.length} 点，从旧到新）`, `Round sample trajectory (${record.samples.length} points, oldest first)`)}</Type>
            <View style={{ borderRadius: 12, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
              {record.samples.map((sample, index) => <View key={`${sample.asOf}-${index}`} style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: index % 2 === 0 ? colors.surface : colors.soft }}>
                <Type size={13} mono weight="500" selectable>{number(sample.priceUsd, true)}</Type>
                <Type size={12} mono muted selectable>{timestamp(sample.asOf, unavailable)}</Type>
              </View>)}
            </View>
          </View>
        </> : null}
      </View>;
    })}
  </View>;

  if (report.kind === 'filings') return <View style={{ gap: 14 }}>
    <Type size={13} muted>{text('公告日、报告期和受理时间含义不同；列表为所选公司的近期公开申报文件。', 'Filing date, report period and acceptance time are distinct. These are recent public filings for the selected company.')}</Type>
    {report.records.slice(0, 20).map(record => <View key={record.accessionNumber} style={{ gap: 12, padding: 18, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Badge label={record.form} accent />
          <Type size={13} mono muted selectable>{record.accessionNumber}</Type>
        </View>
        <Type size={12} mono muted>{text('公告日 ', 'Filed ')}{record.filingDate}</Type>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <MetaCell label={text('公告日', 'Filing date')} value={record.filingDate} />
        <MetaCell label={text('报告期', 'Report period')} value={timestamp(record.reportDate, unavailable)} />
        <MetaCell label={text('SEC 受理时间', 'SEC accepted at')} value={timestamp(record.acceptedAt, unavailable)} />
      </View>
      <View style={{ alignSelf: 'flex-start' }}><Button icon={ExternalLink} label={text('查看 SEC 原始文件', 'View SEC filing')} onPress={() => preview({ title: `SEC · ${record.form}`, url: record.url })} /></View>
    </View>)}
  </View>;

  return <View style={{ gap: 16 }}>
    <View style={{ gap: 10, backgroundColor: colors.soft, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.line }}>
      <Type size={15} weight="600">{text('当前样本主题', 'Themes in this sample')}</Type>
      <Type size={13} muted>{text(`基于当前 ${report.records.length} 条去重新闻的标题与摘要计数，一条可包含多个主题；不代表全网热度，也不证明事件因果。`, `Counts use titles and summaries from ${report.records.length} deduplicated news items. An item may match several themes; this is not a measure of global popularity or evidence of causation.`)}</Type>
      {report.hotspots.length ? <Group>{report.hotspots.map(item => (
        <View key={item.topic} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
          <Type size={13} weight="500">{text(topicNames[item.topic][0], topicNames[item.topic][1])}</Type>
          <Badge label={String(item.count)} accent />
        </View>
      ))}</Group> : <Type size={13} muted>{text('当前样本没有匹配的主题。', 'No matching themes in this sample.')}</Type>}
    </View>
    {report.records.slice(0, 20).map(record => <View key={record.url} style={{ gap: 10, padding: 18, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Badge label={record.publisher ?? text('发布者未提供', 'Publisher not provided')} accent />
          <Badge label={publicHost(record.url) ?? text('链接不可用', 'Link unavailable')} />
        </View>
        <Type size={12} mono muted>{timestamp(record.observedAt, unavailable)}</Type>
      </View>
      <Type size={16} weight="600" selectable>{record.title}</Type>
      <Type size={12} muted>{record.timeKind === 'indexed' ? text('GDELT 索引时间（非发布日期）：', 'GDELT index time (not publication): ') : text('源方发布时间：', 'Provider publication time: ')}{timestamp(record.observedAt, unavailable)}</Type>
      {record.summary ? <Type size={14} muted>{record.summary}</Type> : null}
      <View style={{ alignSelf: 'flex-start' }}><Button icon={ExternalLink} label={text('查看来源页面', 'View source page')} disabled={!publicHost(record.url)} onPress={() => preview({ title: record.publisher ?? report.source.name, url: record.url })} /></View>
    </View>)}
  </View>;
}

export function MarketDataPage({ active, onAnalyze, conversations = [], historyBusy = false, historyError = false, hasMoreHistory = false, onLoadHistory, signedIn = false, initialQuery, initialCompanyQuery, initialCompanyIssuerId, initialCompanyView, initialCompanyAccession }: {
  active: boolean; onAnalyze: (draft: string, conversationId?: string, signal?: AbortSignal) => Promise<boolean>;
  conversations?: { id: string; title: string }[]; historyBusy?: boolean; historyError?: boolean; hasMoreHistory?: boolean;
  onLoadHistory?: (more: boolean) => void; signedIn?: boolean;
  initialQuery?: MarketQuery;
  initialCompanyQuery?: string;
  initialCompanyIssuerId?: string;
  initialCompanyView?: 'overview' | 'filings';
  initialCompanyAccession?: string;
}) {
  const { text, colors, locale } = useDesign();
  const [query, setQuery] = useState<MarketQuery>(initialQuery ?? { kind: 'crypto', asset: 'BTC' });
  const [companies, setCompanies] = useState(Boolean(initialCompanyQuery || initialCompanyIssuerId || initialCompanyView || initialCompanyAccession));
  const [quickCompanyQuery, setQuickCompanyQuery] = useState<string | undefined>(initialCompanyQuery);
  const [quickScenarioId, setQuickScenarioId] = useState<'nvidia' | 'apple' | null>(null);
  const [outbound, setOutbound] = useState<Outbound | null>(null);
  const [sourceDetails, setSourceDetails] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const [handoffError, setHandoffError] = useState(false);
  const [handoffReport, setHandoffReport] = useState<MarketReport | null>(null);
  const [handoffBusy, setHandoffBusy] = useState(false);
  const handoff = useRef<AbortController | null>(null);
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) { setHandoffReport(null); setHandoffBusy(false); }
  }
  useEffect(() => {
    if (!active) { handoff.current?.abort(); handoff.current = null; }
    return () => { handoff.current?.abort(); handoff.current = null; };
  }, [active]);
  const directRead = marketDirectReadAllowed(query, process.env.EXPO_OS);
  const market = useMarketData(query, active && !companies && directRead);
  const loading = market.phase === 'loading';
  const oldResult = Boolean(market.report && (market.stale || market.phase === 'error' || market.phase === 'cancelled'));
  const newsCache = market.report?.kind === 'news' ? market.report.newsCache : undefined;
  const currentProvider = query.kind === 'crypto' ? 'Chainlink · Ethereum' : query.kind === 'filings' ? 'SEC EDGAR' : query.topic === 'central_banks' ? text('美联储 / 欧洲央行', 'Federal Reserve / ECB') : query.topic === 'fed' ? text('美联储', 'Federal Reserve') : 'GDELT';
  const providerUrl = query.kind === 'crypto' ? 'https://docs.chain.link/data-feeds/using-data-feeds' : query.kind === 'filings' ? 'https://www.sec.gov/search-filings/edgar-application-programming-interfaces' : query.topic === 'central_banks' ? 'https://www.ecb.europa.eu/home/html/rss.en.html' : query.topic === 'fed' ? 'https://www.federalreserve.gov/feeds/feeds.htm' : 'https://www.gdeltproject.org/';
  const choose = (next: MarketQuery) => { setCompanies(false); if (marketQueryKey(next) === marketQueryKey(query)) return; market.cancel(); setHandoffError(false); setQuery(next); };
  const openCompanies = (presetQuery?: string) => {
    market.cancel();
    closeHandoff();
    if (presetQuery !== undefined) setQuickCompanyQuery(presetQuery);
    setCompanies(true);
  };
  const preview = (link: Outbound) => { setLinkError(false); setSourceDetails(false); setOutbound(link); };
  const openLink = async () => {
    if (!outbound || !publicHost(outbound.url)) { setLinkError(true); return; }
    try { await Linking.openURL(outbound.url); setOutbound(null); } catch { setLinkError(true); }
  };
  const closeHandoff = () => { handoff.current?.abort(); handoff.current = null; setHandoffReport(null); setHandoffBusy(false); setHandoffError(false); };
  const openHandoff = () => {
    if (!market.report?.records.length || loading || !active) return;
    setHandoffError(false);
    setHandoffReport({ ...market.report, freshness: oldResult ? 'stale' : market.report.freshness });
  };
  const sendToChat = async (conversationId?: string) => {
    if (!handoffReport || !active || handoff.current) return;
    const controller = new AbortController(); handoff.current = controller;
    setHandoffBusy(true); setHandoffError(false);
    try {
      const ok = await onAnalyze(buildResearchDraft(handoffReport, locale), conversationId, controller.signal);
      if (!controller.signal.aborted) { if (ok) setHandoffReport(null); else setHandoffError(true); }
    } catch { if (!controller.signal.aborted) setHandoffError(true); }
    finally { if (handoff.current === controller) { handoff.current = null; setHandoffBusy(false); } }
  };

  return <Page
    title={text('市场资料', 'Market research')}
    description={text('按需查看公开行情、公司公告和新闻标题，核对来源后整理分析草稿。', 'Look up public quotes, company filings and news headlines, then prepare a research draft with its sources.')}
    action={<Button label={text('数据来源', 'Data sources')} onPress={() => setSourceDetails(true)} />}
  >
    {/* Top 3 Research Domain Overview Cards */}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
      <View style={{ flex: 1, minWidth: 200, padding: 14, borderRadius: 16, backgroundColor: !companies && query.kind === 'crypto' ? colors.accentBg : colors.soft, borderWidth: 1, borderColor: !companies && query.kind === 'crypto' ? colors.accent : colors.line, gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Badge label="Chainlink" accent={!companies && query.kind === 'crypto'} />
          <Type size={11} mono muted>BTC · ETH · SOL</Type>
        </View>
        <Button label={text('加密货币行情', 'Crypto quotes')} selected={!companies && query.kind === 'crypto'} onPress={() => choose({ kind: 'crypto', asset: 'BTC' })} />
        <Type size={12} muted>{text('链上美元参考价 + 13 点轮次采样走势', 'On-chain USD reference + 13-point sampled trajectory')}</Type>
      </View>

      <View style={{ flex: 1, minWidth: 200, padding: 14, borderRadius: 16, backgroundColor: companies ? colors.accentBg : colors.soft, borderWidth: 1, borderColor: companies ? colors.accent : colors.line, gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Badge label="SEC · Wikidata" accent={companies} />
          <Type size={11} mono muted>10-K · XBRL</Type>
        </View>
        <Button label={text('全球公司研究', 'Global companies')} selected={companies} onPress={() => openCompanies()} />
        <Type size={12} muted>{text('上市公司检索、年度财务口径与原文片段', 'Global issuer search, annual XBRL & filing excerpts')}</Type>
      </View>

      <View style={{ flex: 1, minWidth: 200, padding: 14, borderRadius: 16, backgroundColor: !companies && query.kind === 'news' ? colors.accentBg : colors.soft, borderWidth: 1, borderColor: !companies && query.kind === 'news' ? colors.accent : colors.line, gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Badge label="Fed · ECB · GDELT" accent={!companies && query.kind === 'news'} />
          <Type size={11} mono muted>{text('共享缓存', 'Shared cache')}</Type>
        </View>
        <Button label={text('新闻热点', 'News themes')} selected={!companies && query.kind === 'news'} onPress={() => choose({ kind: 'news', topic: 'central_banks' })} />
        <Type size={12} muted>{text('央行货币政策公告、市场主题聚类与来源健康', 'Central bank releases, theme clusters & source health')}</Type>
      </View>
    </View>

    {companies ? <CompanyResearchPanel key={quickCompanyQuery ?? 'default'} active={active} onAnalyze={onAnalyze} conversations={conversations} historyBusy={historyBusy} historyError={historyError} hasMoreHistory={hasMoreHistory} onLoadHistory={onLoadHistory} signedIn={signedIn} initialCompanyQuery={quickCompanyQuery} initialCompanyIssuerId={initialCompanyIssuerId} initialCompanyView={initialCompanyView} initialCompanyAccession={initialCompanyAccession} /> : <>
      {/* Query Control Terminal Card */}
      <View style={{ gap: 16, padding: 20, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <Type size={16} weight="600">{query.kind === 'crypto' ? text('选择资产', 'Choose an asset') : query.kind === 'filings' ? text('选择公司', 'Choose a company') : text('选择主题', 'Choose a topic')}</Type>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Badge label={currentProvider} accent />
            <Badge label={text('公开只读', 'Public read-only')} />
          </View>
        </View>

        {query.kind === 'crypto' ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {(['BTC', 'ETH', 'SOL'] as const).map(asset => {
              const info = cryptoMeta[asset];
              const isSelected = query.asset === asset;
              return (
                <View key={asset} style={{ flex: 1, minWidth: 160, padding: 14, borderRadius: 14, backgroundColor: isSelected ? colors.accentBg : colors.soft, borderWidth: 1, borderColor: isSelected ? colors.accent : colors.line, gap: 8 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Type size={12} weight="600" color={isSelected ? colors.accent : colors.muted}>{text(info.zh, info.en)}</Type>
                    <Type size={11} mono muted>{info.feed}</Type>
                  </View>
                  <Button label={asset} selected={isSelected} onPress={() => choose({ kind: 'crypto', asset })} />
                  <Type size={11} muted>{info.network}</Type>
                </View>
              );
            })}
          </View>
        ) : (
          <Group>
            {query.kind === 'filings' ? ([['AAPL', '苹果', 'Apple'], ['MSFT', '微软', 'Microsoft'], ['NVDA', '英伟达', 'NVIDIA']] as const).map(([company, zh, en]) => <Button key={company} label={`${company} · ${text(zh, en)}`} selected={query.company === company} onPress={() => choose({ kind: 'filings', company })} />) : null}
            {query.kind === 'news' ? ([['central_banks', '央行动态', 'Central banks'], ['fed', '美联储', 'Federal Reserve'], ['markets', '金融市场', 'Markets'], ['crypto', '加密资产', 'Crypto'], ['technology', '科技', 'Technology']] as const).map(([topic, zh, en]) => <Button key={topic} label={text(zh, en)} selected={query.topic === topic} onPress={() => choose({ kind: 'news', topic })} />) : null}
          </Group>
        )}

        <View style={{ padding: 12, borderRadius: 12, backgroundColor: colors.soft, gap: 4 }}>
          <Type size={12} muted>{text('来源：', 'Source: ')}{currentProvider}{text(' · 仅公开资料 · 点击后查询', ' · Public data only · Query on tap')}</Type>
          {query.kind === 'crypto' ? <Type size={12} muted>{text('读取以太坊上的 Chainlink 美元参考价，仅提供价格与更新时间；这是预言机参考值，不是交易所实时成交报价。', 'Reads Chainlink USD reference prices on Ethereum, with price and update time only. These oracle values are not live exchange trade quotes.')}</Type> : null}
          {query.kind === 'filings' ? <Type size={12} muted>{text('查询 SEC 公开申报摘要，不包含股票报价。', 'Queries SEC public filing metadata; stock prices are not included.')}</Type> : null}
          {query.kind === 'news' ? <Type size={12} muted>{text('从小Q共享缓存读取公开标题与原文链接。后台约每15分钟检查来源；刷新此页不会向源站追加请求。', 'Reads public headlines and original links from Q’s shared cache. Providers are checked about every 15 minutes; refreshing this page does not add upstream requests.')}</Type> : null}
          {query.kind === 'news' && ['fed', 'central_banks'].includes(query.topic) ? <Type size={12} muted>{text('央行发布频率不固定；这里是官方央行动态，不代表全网财经、科技或加密新闻。', 'Central banks publish on their own schedules. These official releases are not global market, technology or crypto coverage.')}</Type> : null}
          {query.kind === 'news' && !['fed', 'central_banks'].includes(query.topic) ? <Type size={12} muted>{text('此主题保持GDELT来源；限流或不可用时独立显示采集状态，不用央行动态冒充结果。', 'This topic retains GDELT as its source. Collection failures remain visible and are not replaced by central-bank releases.')}</Type> : null}
        </View>

        {!directRead ? <View style={{ gap: 6, padding: 14, borderRadius: 12, backgroundColor: colors.accentBg }}>
          <Type weight="600">{text('请在 App 或官方来源中查看', 'View in the app or at the official source')}</Type>
          <Type size={13} muted>{text('此来源不允许浏览器跨域直接读取，本页不会发送这项请求。在小Q App的「金融数据」中可以查询，也可打开下方官方页面核对资料。', 'This source does not allow direct cross-origin browser reads, so this page will not send that request. Query it in Financial data in the Q app, or check the official page below.')}</Type>
        </View> : null}

        {query.kind !== 'news' ? (
          <>
            <Group>
              {directRead ? <Button primary label={loading ? text('正在查询…', 'Querying…') : market.report ? text('刷新资料', 'Refresh data') : market.phase === 'error' ? text('重试查询', 'Retry query') : text('查询公开资料', 'Query public data')} disabled={!active || loading || market.coolingDown} onPress={market.run} /> : <Button primary icon={ExternalLink} label={text('查看官方来源', 'View official source')} onPress={() => preview({ title: currentProvider, url: marketOfficialPage(query) })} />}
              {loading ? <Button label={text('取消查询', 'Cancel query')} onPress={market.cancel} /> : null}
              <Button icon={ExternalLink} label={text('来源说明', 'Source details')} onPress={() => preview({ title: currentProvider, url: providerUrl })} />
            </Group>

            <View accessibilityLiveRegion="polite" style={{ gap: 6 }}>
              {directRead && market.phase === 'idle' ? <Type size={13} muted>{text('尚未查询；打开页面不会自动请求公开资料。', 'Not queried. Opening this page does not request public data.')}</Type> : null}
              {loading ? <Type size={13} color={colors.accent}>{text('正在读取所选来源；离页或应用进入后台会取消。', 'Reading the selected source. Leaving the page or backgrounding the app cancels the request.')}</Type> : null}
              {market.phase === 'cancelled' ? <Type size={13} muted>{text('查询已取消，迟到的响应不会显示。', 'Query cancelled. Late responses will not be displayed.')}</Type> : null}
              {market.phase === 'error' ? <Type size={14} color={colors.danger}>{marketErrorText(market.error, locale)}</Type> : null}
              {market.coolingDown && !loading ? <Type size={12} mono muted>{text('为尊重来源更新频率与限流，下次可查询时间：', 'To respect source updates and rate limits, next query: ')}{timestamp(market.nextAllowedAt ? new Date(market.nextAllowedAt).toISOString() : null, '—')}</Type> : null}
              {market.phase === 'cooldown' && !market.coolingDown ? <Type size={13} muted>{text('现在可以手动重试。', 'You may retry manually now.')}</Type> : null}
            </View>
          </>
        ) : (
          <View accessibilityLiveRegion="polite" style={{ gap: 8 }}>
            <Group>
              <Button label={loading ? text('正在刷新…', 'Refreshing…') : text('刷新热点', 'Refresh news')} disabled={!active || loading || market.coolingDown} onPress={market.run} />
              {loading ? <Button label={text('取消查询', 'Cancel query')} onPress={market.cancel} /> : null}
              <Button icon={ExternalLink} label={text('来源说明', 'Source details')} onPress={() => preview({ title: currentProvider, url: providerUrl })} />
            </Group>
            {market.phase === 'error' ? <Type size={14} color={colors.danger}>{marketErrorText(market.error, locale)}</Type> : null}
          </View>
        )}
      </View>

      {/* Rich Interactive Initial Workspace (visible before first query completes) */}
      {!market.report ? (
        <View style={{ gap: 18 }}>
          {/* Quick Research Templates */}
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
                style={({ pressed }) => ({
                  flex: 1,
                  minWidth: 200,
                  padding: 14,
                  borderRadius: 14,
                  backgroundColor: quickScenarioId === 'nvidia' ? colors.accentBg : colors.surface,
                  borderWidth: 1,
                  borderColor: quickScenarioId === 'nvidia' ? colors.accent : colors.line,
                  gap: 6,
                  opacity: pressed ? 0.72 : 1,
                })}
              >
                <Badge label={text('公司研究', 'Company')} accent />
                <Type size={14} weight="600">{text('NVIDIA · 英伟达财报速查', 'NVIDIA · Financials & filings')}</Type>
                <Type size={12} muted>{text('点击展开核心研究指标、SEC 入口与检索', 'Tap to inspect key metrics & SEC entry')}</Type>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={text('查看 Apple 全球公司财报', 'Research Apple financials')}
                onPress={() => setQuickScenarioId(curr => curr === 'apple' ? null : 'apple')}
                style={({ pressed }) => ({
                  flex: 1,
                  minWidth: 200,
                  padding: 14,
                  borderRadius: 14,
                  backgroundColor: quickScenarioId === 'apple' ? colors.accentBg : colors.surface,
                  borderWidth: 1,
                  borderColor: quickScenarioId === 'apple' ? colors.accent : colors.line,
                  gap: 6,
                  opacity: pressed ? 0.72 : 1,
                })}
              >
                <Badge label={text('公司研究', 'Company')} accent />
                <Type size={14} weight="600">{text('Apple · 苹果 SEC 年报', 'Apple · SEC annual filings')}</Type>
                <Type size={12} muted>{text('点击展开年度财务口径、风险与原文入口', 'Tap to inspect annual XBRL & filing entry')}</Type>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={text('切换到美联储与欧洲央行动态', 'Switch to central banks news')}
                onPress={() => {
                  setQuickScenarioId(null);
                  choose({ kind: 'news', topic: 'central_banks' });
                }}
                style={({ pressed }) => ({ flex: 1, minWidth: 200, padding: 14, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, gap: 6, opacity: pressed ? 0.72 : 1 })}
              >
                <Badge label={text('宏观政策', 'Macro')} />
                <Type size={14} weight="600">{text('美联储 / 欧洲央行最新动态', 'Fed & ECB policy releases')}</Type>
                <Type size={12} muted>{text('切换至官方央行新闻缓存，核对发布时间', 'Switch to official central bank cache')}</Type>
              </Pressable>
            </View>

            {quickScenarioId ? (
              <View style={{ padding: 16, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.accent, gap: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <Type size={15} weight="600">
                    {quickScenarioId === 'nvidia'
                      ? text('NVIDIA Corp.（NVDA · SEC CIK 0001045810）研究要点', 'NVIDIA Corp. (NVDA · CIK 0001045810) Research Brief')
                      : text('Apple Inc.（AAPL · SEC CIK 0000320193）研究要点', 'Apple Inc. (AAPL · CIK 0000320193) Research Brief')}
                  </Type>
                  <Badge label="SEC EDGAR · 10-K / 10-Q" accent />
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <MetaCell
                    label={text('核心财务维度', 'Core financial metrics')}
                    value={text('营收 · 净利润 · 经营现金流 · 总资产 · 总负债', 'Revenue · Net income · Operating cash flow · Assets · Liabilities')}
                  />
                  <MetaCell
                    label={text('重点关注方向', 'Key focus areas')}
                    value={quickScenarioId === 'nvidia'
                      ? text('数据中心收入占比、毛利率变动、大客户集中度与出口合规披露', 'Data Center mix, gross margin trend, customer concentration & export disclosures')
                      : text('硬件与服务业务结构、毛利率、回购分红现金流及地区营收变化', 'Product vs Services mix, gross margin, capital return & regional revenue')}
                  />
                </View>
                <Group>
                  <Button
                    primary
                    label={text('进入全球公司研究检索', 'Open in Global companies')}
                    onPress={() => openCompanies(quickScenarioId === 'nvidia' ? 'NVIDIA' : 'Apple')}
                  />
                  <Button
                    icon={ExternalLink}
                    label={text('打开 SEC 官方档案页', 'Open SEC official filings')}
                    onPress={() => preview({
                      title: quickScenarioId === 'nvidia' ? 'SEC EDGAR · NVIDIA' : 'SEC EDGAR · Apple',
                      url: quickScenarioId === 'nvidia'
                        ? 'https://www.sec.gov/edgar/browse/?CIK=0001045810'
                        : 'https://www.sec.gov/edgar/browse/?CIK=0000320193',
                    })}
                  />
                </Group>
              </View>
            ) : null}
          </View>

          {/* Local Interactive Volatility & Drawdown Recovery Simulator */}
          <RiskScenarioSimulator />
        </View>
      ) : null}

      {market.report ? <View style={{ gap: 20 }}>
        {/* Result Summary & Metadata Dashboard */}
        <View style={{ gap: 14, padding: 20, borderRadius: 18, backgroundColor: colors.soft, borderLeftWidth: 4, borderLeftColor: oldResult ? colors.muted : colors.accent }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <Type size={16} weight="600">{newsCache?.status === 'unavailable' ? text('暂无可用新闻缓存', 'No available news cache') : newsCache?.status === 'partial' ? text('已取得部分来源', 'Some sources available') : oldResult ? text('旧结果 · 未更新', 'Previous result · not updated') : market.fromCache ? text('本次会话缓存', 'Cached in this session') : text('已获取公开资料', 'Public data retrieved')}</Type>
            <Badge label={oldResult ? text('需刷新', 'Stale') : text('校验通过', 'Verified')} accent={!oldResult} />
          </View>
          {oldResult ? <Type size={13} muted>{text('以下仍是上次成功获取的资料，不代表当前状态。', 'The data below is the last successful result and may not reflect the current state.')}</Type> : null}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <MetaCell label={text('提供方', 'Provider')} value={market.report.source.name} />
            <MetaCell label={text('资料截至（源方）', 'As of (provider)')} value={timestamp(market.report.asOf, text('未提供', 'Not provided'))} />
            <MetaCell label={newsCache ? text('读取缓存时间', 'Cache read time') : text('本次获取', 'Fetched at')} value={timestamp(market.report.fetchedAt, text('未提供', 'Not provided'))} />
            <MetaCell label={text('记录条数', 'Records')} value={String(market.report.records.length)} />
          </View>

          <Type size={12} muted>{market.stale ? text('资料已过期或源方时间较旧，请在允许时刷新。', 'Data has expired or the provider timestamp is old. Refresh when available.') : market.report.freshness === 'unknown' ? text('无法确认资料新鲜度。', 'Data freshness cannot be confirmed.') : text('仍可能存在源方延迟；不保证实时。', 'Provider delays may still apply; real-time data is not guaranteed.')}</Type>

          <Group>
            <Button icon={ExternalLink} label={text('本次资料来源', 'Source of this result')} onPress={() => preview({ title: market.report!.source.name, url: market.report!.source.referenceUrl ?? market.report!.source.url })} />
            <Button primary icon={MessageSquare} label={text('用于对话', 'Use in chat')} disabled={!active || loading || market.report.records.length === 0} onPress={openHandoff} />
          </Group>
          <Type size={12} muted>{text('选择新对话或历史对话，资料会填入草稿，由你确认发送。', 'Choose a new or existing chat. Review the draft before sending it yourself.')}</Type>
        </View>

        {newsCache ? <View style={{ gap: 12 }}>
          <Type size={15} weight="600">{text('各来源采集状态', 'Provider collection status')}</Type>
          <View style={{ gap: 10 }}>
            {newsCache.sources.map(source => <View key={source.id} style={{ gap: 8, padding: 16, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <Type size={14} weight="600">{source.name}</Type>
                <Badge
                  label={source.status === 'ready' ? text('缓存有效', 'Cache available') : source.status === 'stale' ? text('旧缓存', 'Previous cache') : text('暂不可用', 'Unavailable')}
                  accent={source.status === 'ready'}
                  tone={source.status === 'unavailable' ? 'danger' : undefined}
                />
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                <Type size={12} muted selectable>{text('上次成功采集：', 'Last successful collection: ')}{timestamp(source.lastSuccessAt, text('尚无', 'None yet'))}</Type>
                <Type size={12} muted selectable>{text('最近检查：', 'Last checked: ')}{timestamp(source.lastCheckedAt, text('等待首次采集', 'Awaiting first collection'))}</Type>
                <Type size={12} muted selectable>{text('下次后台采集计划：', 'Next scheduled collection: ')}{timestamp(source.retryAt, '—')}</Type>
              </View>
              {source.errorCode ? <Type size={13} color={colors.danger}>{source.errorCode === 'rate_limited' ? text('源方正在限流，后台会按允许时间重试。', 'Provider rate limit active. Collection resumes after the allowed time.') : text('最近一次采集未成功，保留此前通过校验的缓存。', 'The latest collection failed. Previously validated data is preserved.')}</Type> : null}
              <View style={{ alignSelf: 'flex-start' }}><Button icon={ExternalLink} label={text('查看官方来源', 'View official source')} onPress={() => preview({ title: source.name, url: source.url })} /></View>
            </View>)}
          </View>
        </View> : null}

        {!market.report.records.length ? <View style={{ padding: 18, borderRadius: 14, backgroundColor: colors.soft }}><Type muted>{newsCache?.status === 'unavailable' ? text('尚无可展示的成功缓存；不会把读取失败当作“没有新闻”。可按上方计划稍后刷新。', 'No successful cache is available. A failed read does not mean there is no news. Refresh after the scheduled collection.') : text('此次查询没有返回记录。', 'No records returned by this query.')}</Type></View> : <ResultRecords report={market.report} preview={preview} />}

        <View style={{ gap: 6, padding: 14, borderRadius: 12, backgroundColor: colors.soft }}>{market.report.limitations.map(item => <Type key={item} size={12} muted>• {marketLimitationText(item, locale)}</Type>)}</View>

        <View style={{ gap: 10, alignItems: 'flex-start' }}>
          <Button primary icon={MessageSquare} label={text('用于对话', 'Use in chat')} disabled={!active || loading || market.report.records.length === 0} onPress={openHandoff} />
        </View>
      </View> : null}
    </>}

    <Sheet visible={active && Boolean(handoffReport)} title={text('选择对话', 'Choose a chat')} onClose={closeHandoff}>
      <Type muted>{text('只带入这次查询的公开资料。不会自动发送，也不会覆盖已有草稿。', 'Use only this public result. Nothing is sent automatically and existing drafts are preserved.')}</Type>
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

    <Sheet visible={active && sourceDetails} title={text('来源与可用范围', 'Sources and availability')} onClose={() => setSourceDetails(false)}>
      <Type size={14} muted>{text('公开网址不等于业务已连接。来源只有在查询成功后才显示获取时间；本页不读取账户、凭据或个人财务资料。', 'A public URL does not establish a connection. A fetch time appears only after a successful query. This page does not read accounts, credentials or personal financial records.')}</Type>
      <Row title="Chainlink · Ethereum" subtitle={text('公开链上只读参考价；无需钱包或交易，来源更新时间与获取时间分开显示。', 'Public on-chain reference prices, read-only without a wallet or transaction. Source update and retrieval times are shown separately.')} onPress={() => preview({ title: 'Chainlink Data Feeds', url: 'https://docs.chain.link/data-feeds/using-data-feeds' })} />
      <Row title="Wikidata" subtitle={text('全球公司候选与交易所记录；目录不完整，当前上市状态未经独立核验。', 'Global issuer candidates and exchange records; incomplete directory and unverified current listing status.')} onPress={() => preview({ title: 'Wikidata', url: 'https://www.wikidata.org/' })} />
      <Row title="SEC EDGAR" subtitle={text('按需查询 EDGAR 主体目录、申报及标准年度财务数据；不覆盖全球全部财报。', 'On-demand EDGAR issuer directory, filings and standard annual financial facts; global reports are not fully covered.')} onPress={() => preview({ title: 'SEC EDGAR', url: 'https://www.sec.gov/search-filings/edgar-application-programming-interfaces' })} />
      <Row title={text('美联储 / 欧洲央行 / GDELT', 'Federal Reserve / ECB / GDELT')} subtitle={text('小Q后台采集官方RSS与GDELT元数据，共享缓存、独立来源状态；央行动态与原三类新闻分开，未抓取文章全文。', 'Q collects official RSS and GDELT metadata with a shared cache and separate source status. Central-bank releases stay separate from the three GDELT topics. Article bodies are not fetched.')} last />
      <Type size={16} weight="600">{text('需官方权限，未连接', 'Official access required · Not connected')}</Type>
      {externalProviders.map(provider => <Row key={provider.name[1]} title={text(provider.name[0], provider.name[1])} subtitle={`${text('需官方权限，未连接', 'Official access required · Not connected')}\n${publicHost(provider.url)}`} onPress={() => preview({ title: text(provider.name[0], provider.name[1]), url: provider.url })} last />)}
      <Type size={13} muted>{text('官方账号、订阅与数据展示许可须另行确认，本页不提供密钥输入或自动授权。', 'Official accounts, subscriptions and display permissions require separate confirmation. This page has no key-entry or automatic authorization flow.')}</Type>
    </Sheet>

    <Sheet visible={active && Boolean(outbound)} title={text('打开外部来源', 'Open external source')} onClose={() => setOutbound(null)}>
      {outbound ? <>
        <Type weight="600">{outbound.title}</Type>
        <Type>{text('即将打开的域名：', 'Destination hostname: ')}{publicHost(outbound.url) ?? text('无效链接', 'Invalid link')}</Type>
        <Type selectable size={13} muted>{outbound.url}</Type>
        <Type size={13} muted>{text('由外部网站提供内容。打开链接不会验证其业务已接入小Q；本页不自动抓取文章全文。', 'Content is provided by an external website. Opening it does not establish an integration with Q. This page does not automatically fetch article bodies.')}</Type>
        {linkError ? <Type color={colors.danger}>{text('无法打开链接，请重试或复制上方地址。', 'Could not open the link. Retry or copy the address above.')}</Type> : null}
        <Button primary icon={ExternalLink} label={text('继续打开', 'Continue to website')} disabled={!publicHost(outbound.url)} onPress={() => void openLink()} />
        <Button label={text('返回', 'Back')} onPress={() => setOutbound(null)} />
      </> : null}
    </Sheet>
  </Page>;
}
