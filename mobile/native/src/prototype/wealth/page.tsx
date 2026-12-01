import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, View } from 'react-native';
import { fetch as expoFetch } from 'expo/fetch';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Clock,
  ExternalLink,
  GitCompareArrows,
  Landmark,
  Newspaper,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react-native';
import { Action, Choice, Divider, Input, Page, Row, Sheet, Surface, Tag, Type, useDesign } from '../design';
import { selectionFeedback } from '../motion';
import { useQAccount } from '../account/account-state';
import { useFinancialPreview } from '../services/preview-state';
import { FinanceAdPlacement, FinanceAdSettings } from '../finance-ads';
import { findListings, listings, reviewedOn, trustedSource, type Copy as CatalogCopy, type Listing } from '../financial-catalog/catalog';
import {
  findInsurance,
  groups as insuranceGroups,
  insuranceTypes,
  sources as insuranceSources,
  type Copy as InsuranceCopy,
  type InsuranceType,
} from '../insurance/catalog';
import type { InsuranceEntry } from '../insurance/page';
import {
  buildFlashAnalysisDraft,
  buildFundAnalysisDraft,
  buildStockAnalysisDraft,
  formatAmountOrUnclear,
  formatNumOrUnclear,
  formatPctOrUnclear,
  formatVolumeHandsOrUnclear,
  unclearLabel,
  type FinancialFlashItem,
  type FundSnapshot,
  type IndexSnapshot,
  type KlinePeriod,
  type KlineSeries,
  type SearchAssetItem,
  type StockQuote,
} from './cleanse';
import {
  fetchFinancialFlashes,
  fetchFundBundle,
  fetchMarketIndices,
  fetchStockKline,
  fetchStockQuote,
  PRESET_FUNDS,
  PRESET_STOCKS,
  searchEastmoneyAssets,
  type FlashFeedOutcome,
} from './client';
import { FundNavChart, StockKlineChart } from './kline-chart';

export type WealthSectionId = 'stock' | 'fund' | 'insurance' | 'flash';
type FlashFilter = 'all' | 'cls_telegraph' | 'szse_notice' | 'sse_notice';

const PERIOD_OPTIONS: readonly { id: KlinePeriod; zh: string; en: string }[] = [
  { id: '1m', zh: '分时', en: '1m' },
  { id: '5m', zh: '5分', en: '5m' },
  { id: '15m', zh: '15分', en: '15m' },
  { id: '30m', zh: '30分', en: '30m' },
  { id: '60m', zh: '60分', en: '60m' },
  { id: 'day', zh: '日K', en: '1D' },
  { id: 'week', zh: '周K', en: '1W' },
  { id: 'month', zh: '月K', en: '1M' },
];

const ZOOM_OPTIONS = [30, 60, 90] as const;
const CORE_INSURANCE_GROUP_IDS = ['health', 'accident', 'life', 'motor', 'home'] as const;

function trendColor(value: number | null, theme: 'warm' | 'light' | 'dark', fallback: string): string {
  if (value === null || value === 0) return fallback;
  if (theme === 'dark') return value > 0 ? '#F06466' : '#34C78E';
  return value > 0 ? '#D9383A' : '#129968';
}

function PillButton({
  label,
  selected = false,
  disabled = false,
  primary = false,
  icon: Icon,
  onPress,
  badge,
}: {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  primary?: boolean;
  icon?: LucideIcon;
  onPress: () => void;
  badge?: string;
}) {
  const { colors } = useDesign();
  const fg = primary ? colors.onAccent : selected ? colors.accent : colors.ink;
  const bg = primary ? colors.accent : selected ? colors.accentBg : colors.soft;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={() => {
        selectionFeedback();
        onPress();
      }}
      style={({ pressed }) => ({
        minHeight: 44,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 12,
        backgroundColor: bg,
        borderWidth: selected && !primary ? 1 : 0,
        borderColor: selected && !primary ? colors.accent : 'transparent',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        opacity: disabled ? 0.45 : pressed ? 0.72 : 1,
      })}
    >
      {Icon ? <Icon size={15} strokeWidth={1.8} color={fg} /> : null}
      <Type size={13} weight={selected || primary ? '600' : '500'} color={fg}>
        {label}
      </Type>
      {badge ? (
        <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8, backgroundColor: primary ? '#FFFFFF28' : colors.surface }}>
          <Type size={11} mono weight="600" color={fg}>{badge}</Type>
        </View>
      ) : null}
    </Pressable>
  );
}

function MetricCell({ label, value, valueColor }: { label: string; value: string; valueColor?: string }) {
  const { colors } = useDesign();
  return (
    <View style={{ minWidth: 96, flexGrow: 1, flexBasis: '30%', padding: 11, borderRadius: 11, backgroundColor: colors.soft, gap: 4 }}>
      <Type size={11} muted>{label}</Type>
      <Type size={14} mono weight="600" color={valueColor} selectable>{value}</Type>
    </View>
  );
}

export function WealthWorkbenchPage({
  active = true,
  initialSection = 'stock',
  insuranceEntry,
  onAnalyze,
}: {
  active?: boolean;
  initialSection?: WealthSectionId;
  insuranceEntry?: InsuranceEntry;
  onAnalyze?: (draft: string, conversationId?: string, signal?: AbortSignal) => Promise<boolean>;
}) {
  const { colors, theme, text, locale, phone, notify } = useDesign();
  const account = useQAccount();
  const { savedListings, setSavedListings } = useFinancialPreview();
  const u = unclearLabel(locale);

  const [section, setSection] = useState<WealthSectionId>(initialSection);
  const [adSettings, setAdSettings] = useState(false);
  const [outboundLink, setOutboundLink] = useState<{ title: string; url: string } | null>(null);
  const [linkError, setLinkError] = useState(false);

  // Market Indices state
  const [indices, setIndices] = useState<IndexSnapshot[]>([]);
  const [indicesFetchedAt, setIndicesFetchedAt] = useState<string | null>(null);
  const [indicesLoading, setIndicesLoading] = useState(false);

  // Stock & K-line state
  const [selectedSecid, setSelectedSecid] = useState<string>(PRESET_STOCKS[0].secid);
  const [period, setPeriod] = useState<KlinePeriod>('day');
  const [visibleCount, setVisibleCount] = useState<number>(60);
  const [showMa5, setShowMa5] = useState(true);
  const [showMa10, setShowMa10] = useState(true);
  const [showMa20, setShowMa20] = useState(true);
  const [quote, setQuote] = useState<StockQuote | null>(null);
  const [kline, setKline] = useState<KlineSeries | null>(null);
  const [stockLoading, setStockLoading] = useState(false);
  const [stockError, setStockError] = useState<string | null>(null);
  const [watchlistStocks, setWatchlistStocks] = useState<string[]>(['1.600519', '1.510300', '1.000001']);
  const [stockSearchText, setStockSearchText] = useState('');
  const [stockSearchResults, setStockSearchResults] = useState<SearchAssetItem[]>([]);
  const [stockSearching, setStockSearching] = useState(false);

  // Fund state (structured fund + original public finance catalog)
  const [selectedFundCode, setSelectedFundCode] = useState<string>(PRESET_FUNDS[0].code);
  const [fund, setFund] = useState<FundSnapshot | null>(null);
  const [fundLoading, setFundLoading] = useState(false);
  const [fundError, setFundError] = useState<string | null>(null);
  const [watchlistFunds, setWatchlistFunds] = useState<string[]>(['110022', '000009']);
  const [compareFunds, setCompareFunds] = useState<FundSnapshot[]>([]);
  const [fundCompareOpen, setFundCompareOpen] = useState(false);
  const [fundSearchText, setFundSearchText] = useState('');
  const [fundSearchResults, setFundSearchResults] = useState<SearchAssetItem[]>([]);
  const [fundSearching, setFundSearching] = useState(false);

  // Original finance catalog state (preserved)
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogSavedOnly, setCatalogSavedOnly] = useState(false);
  const [catalogSelected, setCatalogSelected] = useState<Listing | null>(null);
  const [catalogComparison, setCatalogComparison] = useState<string[]>([]);
  const [catalogComparing, setCatalogComparing] = useState(false);
  const [catalogChecks, setCatalogChecks] = useState<string[]>([]);

  // Insurance state (moved into Wealth & streamlined)
  const [insQuery, setInsQuery] = useState(insuranceEntry?.query ?? '');
  const [insGroup, setInsGroup] = useState(insuranceEntry?.group ?? 'all');
  const [insShowAllGroups, setInsShowAllGroups] = useState(
    Boolean(insuranceEntry?.group && !CORE_INSURANCE_GROUP_IDS.includes(insuranceEntry.group as (typeof CORE_INSURANCE_GROUP_IDS)[number])),
  );
  const [insSelected, setInsSelected] = useState<InsuranceType | null>(
    insuranceEntry?.insuranceIds?.length === 1
      ? insuranceTypes.find(item => item.id === insuranceEntry.insuranceIds![0]) ?? null
      : null,
  );
  const [insComparison, setInsComparison] = useState<string[]>(insuranceEntry?.insuranceIds ?? []);
  const [insComparing, setInsComparing] = useState((insuranceEntry?.insuranceIds?.length ?? 0) >= 2);

  // Financial Flashes state
  const [flashes, setFlashes] = useState<FlashFeedOutcome | null>(null);
  const [flashLoading, setFlashLoading] = useState(false);
  const [flashError, setFlashError] = useState<string | null>(null);
  const [flashFilter, setFlashFilter] = useState<FlashFilter>('all');
  const [importantOnly, setImportantOnly] = useState(false);
  const [flashKeyword, setFlashKeyword] = useState('');

  const [handoffBusy, setHandoffBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const labelCatalog = (pair: CatalogCopy) => text(pair[0], pair[1]);
  const labelIns = (pair: InsuranceCopy) => text(pair[0], pair[1]);

  const loadIndices = useCallback(async (force = false) => {
    setIndicesLoading(true);
    try {
      const res = await fetchMarketIndices({ transport: expoFetch, force });
      setIndices(res.items);
      setIndicesFetchedAt(res.report.fetchedAtMinute);
    } catch {
      // Keep previous snapshot on transient failure
    } finally {
      setIndicesLoading(false);
    }
  }, []);

  const loadStock = useCallback(async (secid: string, nextPeriod: KlinePeriod, force = false) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStockLoading(true);
    setStockError(null);
    try {
      const [q, k] = await Promise.all([
        fetchStockQuote(secid, { transport: expoFetch, signal: ctrl.signal, force }),
        fetchStockKline(secid, nextPeriod, 120, { transport: expoFetch, signal: ctrl.signal, force }),
      ]);
      if (ctrl.signal.aborted) return;
      setQuote(q);
      setKline(k);
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setStockError(String((err as Error)?.message ?? 'LOAD_FAILED'));
    } finally {
      if (!ctrl.signal.aborted) setStockLoading(false);
    }
  }, []);

  const loadFund = useCallback(async (code: string, force = false) => {
    setFundLoading(true);
    setFundError(null);
    try {
      const data = await fetchFundBundle(code, { transport: expoFetch, force });
      setFund(data);
    } catch (err) {
      setFundError(String((err as Error)?.message ?? 'LOAD_FAILED'));
    } finally {
      setFundLoading(false);
    }
  }, []);

  const loadFlashes = useCallback(async (force = false) => {
    setFlashLoading(true);
    setFlashError(null);
    try {
      const data = await fetchFinancialFlashes({ transport: expoFetch, force });
      setFlashes(data);
    } catch (err) {
      setFlashError(String((err as Error)?.message ?? 'LOAD_FAILED'));
    } finally {
      setFlashLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      void loadIndices(false);
      void loadStock(selectedSecid, period, false);
    });
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [active, loadIndices, loadStock, period, selectedSecid]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      if (section === 'fund') void loadFund(selectedFundCode, false);
      if (section === 'flash' && !flashes && !flashLoading) void loadFlashes(false);
    });
    return () => { cancelled = true; };
  }, [active, section, selectedFundCode, loadFund, flashes, flashLoading, loadFlashes]);

  const handleSearch = async (mode: 'stock' | 'fund') => {
    const kw = mode === 'stock' ? stockSearchText.trim() : fundSearchText.trim();
    if (!kw) {
      if (mode === 'stock') setStockSearchResults([]);
      else setFundSearchResults([]);
      return;
    }
    if (mode === 'stock') setStockSearching(true);
    else setFundSearching(true);
    try {
      const items = await searchEastmoneyAssets(kw, mode, { transport: expoFetch });
      if (mode === 'stock') setStockSearchResults(items);
      else setFundSearchResults(items);
      if (!items.length) notify(text('未找到匹配的标的，请尝试代码或简称。', 'No matching asset found.'));
    } catch {
      notify(text('搜索暂不可用，请稍后重试。', 'Search is temporarily unavailable.'));
    } finally {
      if (mode === 'stock') setStockSearching(false);
      else setFundSearching(false);
    }
  };

  const triggerAiAnalyze = async (draft: string) => {
    if (!onAnalyze) {
      notify(text('请从主界面进入以使用 AI 对话分析。', 'Open from main shell to analyze with AI.'));
      return;
    }
    setHandoffBusy(true);
    try {
      const ok = await onAnalyze(draft);
      if (!ok) notify(text('当前对话已有未发送草稿或正在回复，请先处理后再带入。', 'Finish or clear the current chat draft before handoff.'));
    } finally {
      setHandoffBusy(false);
    }
  };

  const toggleStockWatch = (secid: string) => {
    setWatchlistStocks(curr => curr.includes(secid) ? curr.filter(id => id !== secid) : [secid, ...curr].slice(0, 12));
  };

  const toggleFundWatch = (code: string) => {
    setWatchlistFunds(curr => curr.includes(code) ? curr.filter(id => id !== code) : [code, ...curr].slice(0, 12));
  };

  const toggleFundCompare = (item: FundSnapshot) => {
    setCompareFunds(curr => {
      if (curr.some(x => x.code === item.code)) return curr.filter(x => x.code !== item.code);
      return [...curr, item].slice(-2);
    });
  };

  const toggleCatalogComparison = (id: string) => {
    setCatalogComparison(curr => curr.includes(id) ? curr.filter(v => v !== id) : [...curr, id].slice(-2));
  };

  const saveCatalogItem = (item: Listing) => {
    if (!account.session) {
      setCatalogSelected(null);
      account.requestAuth();
      return;
    }
    setSavedListings(curr => curr.includes(item.id) ? curr.filter(id => id !== item.id) : [...curr, item.id]);
  };

  const toggleInsuranceCompare = (id: string) => {
    setInsComparison(curr => curr.includes(id) ? curr.filter(item => item !== id) : [...curr, id].slice(-3));
  };

  const catalogMatches = useMemo(
    () => findListings('finance', catalogQuery).filter(item => !catalogSavedOnly || savedListings.includes(item.id)),
    [catalogQuery, catalogSavedOnly, savedListings],
  );
  const catalogCompareItems = useMemo(
    () => listings.filter(item => catalogComparison.includes(item.id)),
    [catalogComparison],
  );

  const visibleInsuranceGroups = useMemo(
    () => insShowAllGroups ? insuranceGroups : insuranceGroups.filter(g => CORE_INSURANCE_GROUP_IDS.includes(g.id as (typeof CORE_INSURANCE_GROUP_IDS)[number])),
    [insShowAllGroups],
  );

  const insuranceMatches = useMemo(() => {
    const all = findInsurance(insQuery, insGroup);
    if (insShowAllGroups || insQuery.trim() || insGroup !== 'all') return all;
    return all.filter(item => CORE_INSURANCE_GROUP_IDS.includes(item.group as (typeof CORE_INSURANCE_GROUP_IDS)[number]));
  }, [insGroup, insQuery, insShowAllGroups]);

  const filteredFlashes = useMemo(() => {
    const sourceList = flashes?.items ?? [];
    const kw = flashKeyword.trim().toLowerCase();
    return sourceList.filter(item => {
      if (flashFilter !== 'all' && item.source !== flashFilter) return false;
      if (importantOnly && item.importance !== 'high') return false;
      if (kw && !`${item.title} ${item.summary ?? ''} ${item.tags.join(' ')}`.toLowerCase().includes(kw)) return false;
      return true;
    });
  }, [flashFilter, flashKeyword, flashes?.items, importantOnly]);

  const openExternal = async () => {
    if (!outboundLink) return;
    try {
      const parsed = new URL(outboundLink.url);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
        setLinkError(true);
        return;
      }
      await Linking.openURL(parsed.toString());
      setOutboundLink(null);
    } catch {
      setLinkError(true);
    }
  };

  const handleGlobalRefresh = () => {
    void loadIndices(true);
    if (section === 'stock') void loadStock(selectedSecid, period, true);
    else if (section === 'fund') void loadFund(selectedFundCode, true);
    else if (section === 'flash') void loadFlashes(true);
    notify(text('已刷新最新数据', 'Refreshing latest data'));
  };

  const renderCatalogDetails = (item: Listing) => (
    <>
      <Row title={text('了解内容', 'Overview')} subtitle={labelCatalog(item.summary)} />
      <Row title={text('办理条件', 'Eligibility')} subtitle={labelCatalog(item.eligibility)} />
      <Row title={text('费用与价格', 'Costs and pricing')} subtitle={labelCatalog(item.costs)} />
      <Row title={text('需要注意', 'Important considerations')} subtitle={labelCatalog(item.risk)} last />
    </>
  );

  const renderInsuranceDetails = (item: InsuranceType) => {
    const category = insuranceGroups.find(v => v.id === item.group)!;
    return (
      <>
        <Row title={text('保障方向', 'Coverage overview')} subtitle={labelIns(item.coverage)} />
        <Row title={text('重点核对', 'Key considerations')} subtitle={text(item.caution, category.questions[1])} />
        <Row title={text('投保前问清楚', 'Questions before buying')} subtitle={labelIns(category.questions)} />
        <Row title={text('理赔材料参考', 'Claim preparation')} subtitle={labelIns(category.claims)} last />
        <Type size={12} muted>{text('具体保障、除外责任、材料及价格以所选产品条款和保险公司要求为准。', 'Coverage, exclusions and pricing depend on the policy and insurer.')}</Type>
      </>
    );
  };

  const sectionTabs: { id: WealthSectionId; zh: string; en: string; icon: LucideIcon }[] = [
    { id: 'stock', zh: '股票', en: 'Stocks', icon: BarChart3 },
    { id: 'fund', zh: '基金', en: 'Funds', icon: TrendingUp },
    { id: 'insurance', zh: '保险', en: 'Insurance', icon: ShieldCheck },
    { id: 'flash', zh: '快讯', en: 'Flashes', icon: Newspaper },
  ];

  return (
    <Page
      title={text('理财', 'Wealth')}
      description={text(
        '股票行情、基金净值、保险保障与实时快讯一站浏览。小Q不受理开户、下单或付款。',
        'Stocks, funds, insurance coverage and live market flashes in one workspace. Q does not process orders or payments.',
      )}
      action={
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <PillButton
            label={text('刷新', 'Refresh')}
            icon={RefreshCw}
            disabled={stockLoading || fundLoading || flashLoading || indicesLoading}
            onPress={handleGlobalRefresh}
          />
          <PillButton
            label={text('广告设置', 'Ads')}
            onPress={() => setAdSettings(true)}
          />
        </View>
      }
    >
      <FinanceAdPlacement category={section === 'insurance' ? 'insurance' : 'finance'} />
      <FinanceAdSettings visible={adSettings} onClose={() => setAdSettings(false)} />

      {/* Live Index Ribbon */}
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Activity size={14} color={colors.accent} />
            <Type size={12} weight="600" muted>{text('核心指数（点击查看K线）', 'Core Indices (tap for K-line)')}</Type>
          </View>
          {indicesFetchedAt ? (
            <Type size={11} mono muted>
              {text('更新 ', 'Updated ')}{indicesFetchedAt}
            </Type>
          ) : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {indices.length ? indices.map(idx => {
            const activeIdx = section === 'stock' && selectedSecid === idx.secid;
            const c = trendColor(idx.changePct, theme, colors.ink);
            return (
              <Pressable
                key={idx.secid}
                accessibilityRole="button"
                accessibilityLabel={`${idx.name} ${formatNumOrUnclear(idx.price, locale)} ${formatPctOrUnclear(idx.changePct, locale)}`}
                onPress={() => {
                  selectionFeedback();
                  setSelectedSecid(idx.secid);
                  setSection('stock');
                }}
                style={({ pressed }) => ({
                  minWidth: 132,
                  paddingHorizontal: 14,
                  paddingVertical: 11,
                  borderRadius: 14,
                  backgroundColor: activeIdx ? colors.accentBg : colors.soft,
                  borderWidth: 1,
                  borderColor: activeIdx ? colors.accent : colors.line,
                  gap: 3,
                  opacity: pressed ? 0.72 : 1,
                })}
              >
                <Type size={12} weight="600" numberOfLines={1}>{idx.name}</Type>
                <Type size={16} mono weight="600" color={c}>{formatNumOrUnclear(idx.price, locale)}</Type>
                <Type size={11} mono weight="500" color={c}>
                  {formatPctOrUnclear(idx.changePct, locale)} · {idx.updatedAtMinute ? idx.updatedAtMinute.slice(11, 16) : u}
                </Type>
              </Pressable>
            );
          }) : (
            <View style={{ paddingHorizontal: 16, paddingVertical: 14, borderRadius: 12, backgroundColor: colors.soft, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {indicesLoading ? <ActivityIndicator size="small" color={colors.accent} /> : null}
              <Type size={12} muted>{indicesLoading ? text('正在加载核心指数…', 'Loading core indices...') : text('核心指数暂未加载，点击刷新重试。', 'Indices unavailable. Tap Refresh.')}</Type>
            </View>
          )}
        </ScrollView>
      </View>

      {/* Primary Segmented Navigation: Stocks | Funds | Insurance | Flashes */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 6, borderRadius: 16, backgroundColor: colors.soft }}>
        {sectionTabs.map(tab => (
          <View key={tab.id} style={{ flexGrow: 1, minWidth: phone ? '46%' : 140 }}>
            <PillButton
              label={text(tab.zh, tab.en)}
              icon={tab.icon}
              selected={section === tab.id}
              onPress={() => setSection(tab.id)}
            />
          </View>
        ))}
      </View>

      {/* ==================== SECTION 1: STOCKS & K-LINE ==================== */}
      {section === 'stock' ? (
        <View style={{ gap: 18 }}>
          <Surface style={{ gap: 12, padding: 16 }}>
            <View style={{ flexDirection: phone ? 'column' : 'row', gap: 10, alignItems: phone ? 'stretch' : 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <Input
                  label={text('搜索 A股 / ETF / 指数', 'Search A-share / ETF / Index')}
                  value={stockSearchText}
                  onChangeText={setStockSearchText}
                  onSubmitEditing={() => void handleSearch('stock')}
                  placeholder={text('输入代码或名称，例如 600519、宁德时代、510300', 'Code or name, e.g. 600519, 510300')}
                />
              </View>
              <Action
                label={stockSearching ? text('搜索中…', 'Searching…') : text('搜索标的', 'Search')}
                icon={Search}
                disabled={stockSearching}
                onPress={() => void handleSearch('stock')}
              />
            </View>

            {stockSearchResults.length ? (
              <View style={{ gap: 6, paddingTop: 4 }}>
                <Type size={12} muted>{text('搜索结果（点击切换）', 'Search results (tap to select)')}</Type>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {stockSearchResults.map(item => (
                    <PillButton
                      key={item.id}
                      label={`${item.name} ${item.code}`}
                      badge={item.badge}
                      selected={selectedSecid === item.id}
                      onPress={() => {
                        setSelectedSecid(item.id);
                        setStockSearchResults([]);
                      }}
                    />
                  ))}
                </View>
              </View>
            ) : null}

            <View style={{ gap: 6 }}>
              <Type size={12} muted>{text('热门标的与自选', 'Popular & Watchlist')}</Type>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {PRESET_STOCKS.map(item => (
                  <PillButton
                    key={item.secid}
                    label={item.name}
                    badge={watchlistStocks.includes(item.secid) ? '★' : item.tag}
                    selected={selectedSecid === item.secid}
                    onPress={() => setSelectedSecid(item.secid)}
                  />
                ))}
              </ScrollView>
            </View>
          </Surface>

          {stockLoading && !quote ? (
            <Surface style={{ alignItems: 'center', gap: 10, paddingVertical: 32 }}>
              <ActivityIndicator color={colors.accent} />
              <Type size={13} muted>{text('正在加载分钟级行情与 K 线…', 'Loading minute-level quote and K-line...')}</Type>
            </Surface>
          ) : stockError && !quote ? (
            <Surface style={{ gap: 10 }}>
              <Type weight="600" color={colors.danger}>{text('行情读取失败', 'Failed to load quote')}</Type>
              <Type size={13} muted>{text('网络受限或数据源暂不可用，请稍后重试。', 'Network or source unavailable.')} ({stockError})</Type>
              <Action label={text('重试', 'Retry')} icon={RefreshCw} onPress={() => void loadStock(selectedSecid, period, true)} />
            </Surface>
          ) : quote ? (
            <View style={{ gap: 16 }}>
              <Surface style={{ gap: 14, padding: 18 }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                  <View style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Type size={22} weight="600">{quote.name}</Type>
                      <Tag accent>{quote.code}</Tag>
                      <Tag>{text(quote.marketLabel[0], quote.marketLabel[1])}</Tag>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
                      <Type size={32} mono weight="600" color={trendColor(quote.changePct, theme, colors.ink)} selectable>
                        {formatNumOrUnclear(quote.price, locale, quote.decimals)}
                      </Type>
                      <Type size={15} mono weight="600" color={trendColor(quote.changePct, theme, colors.muted)}>
                        {quote.change !== null ? `${quote.change > 0 ? '+' : ''}${quote.change.toFixed(quote.decimals)}` : u}
                      </Type>
                      <View style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8, backgroundColor: colors.surface }}>
                        <Type size={14} mono weight="600" color={trendColor(quote.changePct, theme, colors.muted)}>
                          {formatPctOrUnclear(quote.changePct, locale)}
                        </Type>
                      </View>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Clock size={12} color={colors.muted} />
                      <Type size={12} mono muted>
                        {text('行情时间：', 'Quote: ')}{quote.updatedAtMinute ?? u}
                      </Type>
                    </View>
                  </View>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <PillButton
                      label={watchlistStocks.includes(quote.secid) ? text('已加自选', 'Watchlisted') : text('加自选', 'Watchlist')}
                      icon={Star}
                      selected={watchlistStocks.includes(quote.secid)}
                      onPress={() => toggleStockWatch(quote.secid)}
                    />
                    <PillButton
                      label={handoffBusy ? text('准备中…', 'Preparing…') : text('AI 诊断', 'AI Diagnose')}
                      icon={Sparkles}
                      primary
                      disabled={handoffBusy}
                      onPress={() => void triggerAiAnalyze(buildStockAnalysisDraft(quote, kline, 'trend', locale))}
                    />
                  </View>
                </View>

                <Divider />
                <View style={{ gap: 10 }}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {PERIOD_OPTIONS.map(opt => (
                      <PillButton
                        key={opt.id}
                        label={text(opt.zh, opt.en)}
                        selected={period === opt.id}
                        onPress={() => setPeriod(opt.id)}
                      />
                    ))}
                  </ScrollView>
                  {period !== '1m' ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        <PillButton label="MA5" selected={showMa5} onPress={() => setShowMa5(v => !v)} />
                        <PillButton label="MA10" selected={showMa10} onPress={() => setShowMa10(v => !v)} />
                        <PillButton label="MA20" selected={showMa20} onPress={() => setShowMa20(v => !v)} />
                      </View>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {ZOOM_OPTIONS.map(cnt => (
                          <PillButton
                            key={cnt}
                            label={text(`${cnt}根`, `${cnt} bars`)}
                            selected={visibleCount === cnt}
                            onPress={() => setVisibleCount(cnt)}
                          />
                        ))}
                      </View>
                    </View>
                  ) : null}
                </View>
              </Surface>

              {/* Chart + Side Structured Data Matrix */}
              <View style={{ flexDirection: phone ? 'column' : 'row', gap: 16, alignItems: 'stretch' }}>
                <View style={{ flex: phone ? undefined : 1.55, minWidth: 0 }}>
                  {stockLoading ? (
                    <View style={{ padding: 12, alignItems: 'center', flexDirection: 'row', gap: 8 }}>
                      <ActivityIndicator size="small" color={colors.accent} />
                      <Type size={12} muted>{text('正在切换周期 K 线…', 'Loading K-line...')}</Type>
                    </View>
                  ) : null}
                  {kline ? (
                    <StockKlineChart
                      series={kline}
                      visibleCount={visibleCount}
                      showMa5={showMa5}
                      showMa10={showMa10}
                      showMa20={showMa20}
                    />
                  ) : null}
                </View>

                <View style={{ flex: phone ? undefined : 1, minWidth: 0, gap: 10 }}>
                  <Type size={14} weight="600">{text('盘口与核心指标', 'Quote & Key Metrics')}</Type>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <MetricCell label={text('今开', 'Open')} value={formatNumOrUnclear(quote.open, locale, quote.decimals)} />
                    <MetricCell label={text('昨收', 'Prev Close')} value={formatNumOrUnclear(quote.preClose, locale, quote.decimals)} />
                    <MetricCell label={text('最高', 'High')} value={formatNumOrUnclear(quote.high, locale, quote.decimals)} valueColor={trendColor(1, theme, colors.ink)} />
                    <MetricCell label={text('最低', 'Low')} value={formatNumOrUnclear(quote.low, locale, quote.decimals)} valueColor={trendColor(-1, theme, colors.ink)} />
                    <MetricCell label={text('成交量', 'Volume')} value={formatVolumeHandsOrUnclear(quote.volumeHands, locale)} />
                    <MetricCell label={text('成交额', 'Turnover')} value={formatAmountOrUnclear(quote.amountCny, locale)} />
                    <MetricCell label={text('振幅', 'Amplitude')} value={formatPctOrUnclear(quote.amplitudePct, locale, false)} />
                    <MetricCell label={text('换手率', 'Turn Rate')} value={formatPctOrUnclear(quote.turnoverPct, locale, false)} />
                    <MetricCell label={text('量比', 'Vol Ratio')} value={formatNumOrUnclear(quote.volumeRatio, locale)} />
                    <MetricCell label={text('动态市盈率', 'PE (Dyn)')} value={formatNumOrUnclear(quote.peDynamic, locale)} />
                    <MetricCell label={text('市净率', 'PB')} value={formatNumOrUnclear(quote.pbRatio, locale)} />
                    <MetricCell label={text('总市值', 'Mkt Cap')} value={formatAmountOrUnclear(quote.totalMarketCap, locale)} />
                    <MetricCell label={text('流通市值', 'Float Cap')} value={formatAmountOrUnclear(quote.floatMarketCap, locale)} />
                  </View>
                </View>
              </View>

              <Surface style={{ gap: 10, padding: 16 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={15} color={colors.accent} />
                  <Type size={14} weight="600">{text('小Q 金融 Agent 快捷分析', 'Q Finance Agent Quick Prompts')}</Type>
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <PillButton
                    label={text('诊断当前走势与支撑阻力', 'Trend & levels')}
                    icon={Sparkles}
                    disabled={handoffBusy}
                    onPress={() => void triggerAiAnalyze(buildStockAnalysisDraft(quote, kline, 'trend', locale))}
                  />
                  <PillButton
                    label={text('量价与 MA 均线拆解', 'Volume & MA')}
                    disabled={handoffBusy}
                    onPress={() => void triggerAiAnalyze(buildStockAnalysisDraft(quote, kline, 'volume_ma', locale))}
                  />
                  <PillButton
                    label={text('估值与风险点体检', 'Valuation & risks')}
                    disabled={handoffBusy}
                    onPress={() => void triggerAiAnalyze(buildStockAnalysisDraft(quote, kline, 'valuation', locale))}
                  />
                  <PillButton
                    label={text('带入对话自由提问', 'Ask in chat')}
                    disabled={handoffBusy}
                    onPress={() => void triggerAiAnalyze(buildStockAnalysisDraft(quote, kline, 'custom', locale))}
                  />
                </View>
              </Surface>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* ==================== SECTION 2: FUNDS + ORIGINAL WEALTH CATALOG ==================== */}
      {section === 'fund' ? (
        <View style={{ gap: 20 }}>
          <Surface style={{ gap: 12, padding: 16 }}>
            <View style={{ flexDirection: phone ? 'column' : 'row', gap: 10, alignItems: phone ? 'stretch' : 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <Input
                  label={text('搜索公募基金', 'Search Mutual Funds')}
                  value={fundSearchText}
                  onChangeText={setFundSearchText}
                  onSubmitEditing={() => void handleSearch('fund')}
                  placeholder={text('输入6位基金代码或名称，例如 110022、易方达消费', '6-digit code or name, e.g. 110022')}
                />
              </View>
              <Action
                label={fundSearching ? text('搜索中…', 'Searching…') : text('搜索基金', 'Search')}
                icon={Search}
                disabled={fundSearching}
                onPress={() => void handleSearch('fund')}
              />
            </View>
            {fundSearchResults.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {fundSearchResults.map(item => (
                  <PillButton
                    key={item.id}
                    label={`${item.name} (${item.code})`}
                    badge={item.badge}
                    selected={selectedFundCode === item.code}
                    onPress={() => {
                      setSelectedFundCode(item.code);
                      setFundSearchResults([]);
                    }}
                  />
                ))}
              </View>
            ) : null}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {PRESET_FUNDS.map(item => (
                <PillButton
                  key={item.code}
                  label={item.name}
                  badge={watchlistFunds.includes(item.code) ? '★' : item.tag}
                  selected={selectedFundCode === item.code}
                  onPress={() => setSelectedFundCode(item.code)}
                />
              ))}
            </ScrollView>
          </Surface>

          {fundLoading && !fund ? (
            <Surface style={{ alignItems: 'center', gap: 10, paddingVertical: 32 }}>
              <ActivityIndicator color={colors.accent} />
              <Type size={13} muted>{text('正在加载基金净值与重仓数据…', 'Loading fund NAV and holdings...')}</Type>
            </Surface>
          ) : fundError && !fund ? (
            <Surface style={{ gap: 10, padding: 16 }}>
              <Type weight="600">{text('基金实时净值暂不可用', 'Live fund NAV unavailable here')}</Type>
              <Type size={13} muted>
                {text(
                  '当前在桌面浏览器预览下，公募基金移动端接口受跨域或终端策略限制（iOS / Android 原生端可正常读取）。你可以在下方继续查看公开理财产品资料，或前往场内 ETF 查看实时行情与 K 线。',
                  'In desktop browser preview, mobile fund endpoints are restricted by browser CORS/UA policy (available in native iOS/Android). You can browse public offerings below or view live ETF quotes & K-lines.',
                )}
              </Type>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <PillButton label={text('重试加载', 'Retry')} icon={RefreshCw} onPress={() => void loadFund(selectedFundCode, true)} />
                <PillButton
                  label={text('查看沪深300ETF行情', 'View CSI 300 ETF')}
                  icon={BarChart3}
                  primary
                  onPress={() => {
                    setSelectedSecid('1.510300');
                    setSection('stock');
                  }}
                />
              </View>
            </Surface>
          ) : fund ? (
            <View style={{ gap: 16 }}>
              <Surface style={{ gap: 14, padding: 18 }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12 }}>
                  <View style={{ gap: 6, flex: 1, minWidth: 220 }}>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                      <Type size={20} weight="600">{fund.name}</Type>
                      <Tag accent>{fund.code}</Tag>
                      <Tag>{fund.fundType ?? u}</Tag>
                      <Tag>{fund.riskLevel ?? u}</Tag>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 14, flexWrap: 'wrap' }}>
                      <View>
                        <Type size={11} muted>{text('单位净值', 'Unit NAV')} ({fund.navDate ?? u})</Type>
                        <Type size={28} mono weight="600">{formatNumOrUnclear(fund.unitNav, locale, 4)}</Type>
                      </View>
                      <View>
                        <Type size={11} muted>{text('日涨跌幅', 'Daily')}</Type>
                        <Type size={20} mono weight="600" color={trendColor(fund.dailyChangePct, theme, colors.muted)}>
                          {formatPctOrUnclear(fund.dailyChangePct, locale)}
                        </Type>
                      </View>
                      <View>
                        <Type size={11} muted>{text('累计净值', 'Acc NAV')}</Type>
                        <Type size={16} mono weight="500">{formatNumOrUnclear(fund.accNav, locale, 4)}</Type>
                      </View>
                    </View>
                    <Type size={12} mono muted>
                      {text('更新时间：', 'Updated: ')}{fund.updatedAtMinute ?? u}
                    </Type>
                  </View>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignSelf: 'flex-start' }}>
                    <PillButton
                      label={watchlistFunds.includes(fund.code) ? text('已关注', 'Saved') : text('关注', 'Save')}
                      icon={Star}
                      selected={watchlistFunds.includes(fund.code)}
                      onPress={() => toggleFundWatch(fund.code)}
                    />
                    <PillButton
                      label={compareFunds.some(x => x.code === fund.code) ? text('已加入对比', 'In Compare') : text('加入对比', 'Compare')}
                      icon={GitCompareArrows}
                      badge={`${compareFunds.length}/2`}
                      selected={compareFunds.some(x => x.code === fund.code)}
                      onPress={() => toggleFundCompare(fund)}
                    />
                    {compareFunds.length === 2 ? (
                      <PillButton label={text('打开对比', 'View Compare')} primary onPress={() => setFundCompareOpen(true)} />
                    ) : null}
                    <PillButton
                      label={text('AI 基金体检', 'AI Review')}
                      icon={Sparkles}
                      primary
                      disabled={handoffBusy}
                      onPress={() => void triggerAiAnalyze(buildFundAnalysisDraft(fund, locale))}
                    />
                  </View>
                </View>

                <Divider />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <MetricCell
                    label={`${text('近1月收益', '1M Return')} (${text('排名', 'Rank')} ${fund.rank1m ?? u})`}
                    value={formatPctOrUnclear(fund.return1m, locale)}
                    valueColor={trendColor(fund.return1m, theme, colors.muted)}
                  />
                  <MetricCell
                    label={`${text('近3月收益', '3M Return')} (${text('排名', 'Rank')} ${fund.rank3m ?? u})`}
                    value={formatPctOrUnclear(fund.return3m, locale)}
                    valueColor={trendColor(fund.return3m, theme, colors.muted)}
                  />
                  <MetricCell
                    label={`${text('近6月收益', '6M Return')} (${text('排名', 'Rank')} ${fund.rank6m ?? u})`}
                    value={formatPctOrUnclear(fund.return6m, locale)}
                    valueColor={trendColor(fund.return6m, theme, colors.muted)}
                  />
                  <MetricCell
                    label={`${text('近1年收益', '1Y Return')} (${text('排名', 'Rank')} ${fund.rank1y ?? u})`}
                    value={formatPctOrUnclear(fund.return1y, locale)}
                    valueColor={trendColor(fund.return1y, theme, colors.muted)}
                  />
                </View>
              </Surface>

              <View style={{ gap: 8 }}>
                <Type size={15} weight="600">{text('历史单位净值走势', 'Historical Unit NAV')}</Type>
                <FundNavChart history={fund.history} />
              </View>

              <View style={{ gap: 8 }}>
                <Type size={15} weight="600">{text('费率、规模与基金档案', 'Fees, Size & Profile')}</Type>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <MetricCell label={text('申购状态', 'Buy Status')} value={fund.buyStatus ?? u} />
                  <MetricCell label={text('赎回状态', 'Redeem Status')} value={fund.redeemStatus ?? u} />
                  <MetricCell label={text('折后费率', 'Discount Fee')} value={fund.discountFeeRate ?? u} />
                  <MetricCell label={text('原申购费率', 'Standard Fee')} value={fund.sourceFeeRate ?? u} />
                  <MetricCell label={text('起购金额(元)', 'Min Buy (CNY)')} value={formatNumOrUnclear(fund.minPurchaseCny, locale, 0)} />
                  <MetricCell label={text('最新规模', 'Fund Size')} value={formatAmountOrUnclear(fund.fundSizeCny, locale)} />
                  <MetricCell label={text('基金公司', 'Fund House')} value={fund.company ?? u} />
                  <MetricCell label={text('基金经理', 'Manager')} value={fund.manager ?? u} />
                </View>
              </View>

              <View style={{ gap: 8 }}>
                <Type size={15} weight="600">{text('重仓持股（点击联动查看K线）', 'Top Holdings (tap for K-line)')}</Type>
                {fund.holdings.length ? (
                  <View style={{ borderRadius: 14, borderWidth: 1, borderColor: colors.line, overflow: 'hidden', backgroundColor: colors.surface }}>
                    {fund.holdings.map((h, idx) => (
                      <Row
                        key={h.code}
                        title={`${h.name} (${h.code})`}
                        subtitle={`${h.industry ?? u} · ${h.changeType ?? u} ${h.changePct !== null ? `${h.changePct}%` : u}`}
                        right={<Type size={14} mono weight="600">{formatPctOrUnclear(h.ratioPct, locale, false)}</Type>}
                        onPress={h.secid ? () => {
                          setSelectedSecid(h.secid!);
                          setSection('stock');
                        } : undefined}
                        last={idx === fund.holdings.length - 1}
                      />
                    ))}
                  </View>
                ) : (
                  <Surface style={{ padding: 16 }}>
                    <Type size={13} muted>{text('该基金重仓持股明细：不清楚。', 'Top holdings: Unclear.')}</Type>
                  </Surface>
                )}
              </View>
            </View>
          ) : null}

          {/* Original Finance Public Products Directory (preserved in full) */}
          <Divider />
          <View style={{ gap: 14 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Type size={17} weight="600">{text('公开理财产品与机构资料', 'Public Investment Offerings')}</Type>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <Tag accent>{text('官方公开信息', 'Official public info')}</Tag>
                <Tag>{text('付款未开放', 'Payments unavailable')}</Tag>
              </View>
            </View>
            <Input
              label={text('搜索机构、产品或代码', 'Search provider, product or code')}
              value={catalogQuery}
              onChangeText={setCatalogQuery}
              placeholder={text('输入关键词，如 易方达、华夏、000009', 'Enter a keyword')}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Choice label={text('全部', 'All')} selected={!catalogSavedOnly} onPress={() => setCatalogSavedOnly(false)} />
              <Choice
                label={text('我的收藏', 'Saved')}
                selected={catalogSavedOnly}
                onPress={() => { if (!account.session) account.requestAuth(); else setCatalogSavedOnly(true); }}
              />
              <Action
                kind="secondary"
                label={text(`对比 ${catalogComparison.length}/2`, `Compare ${catalogComparison.length}/2`)}
                disabled={catalogComparison.length !== 2}
                onPress={() => setCatalogComparing(true)}
              />
            </View>
            <Type size={12} muted>{text(`公开资料整理于 ${reviewedOn}，并非实时报价或合作认证。`, `Public information reviewed on ${reviewedOn}; not live pricing or a partnership.`)}</Type>
            {!catalogMatches.length ? (
              <Surface style={{ gap: 10, padding: 16 }}>
                <Type size={14}>{catalogSavedOnly ? text('本次登录会话暂无收藏。', 'No saved entries in this session.') : text('没有匹配的机构或产品。', 'No matching provider or product.')}</Type>
                <Action kind="secondary" label={text('查看全部', 'View all')} onPress={() => { setCatalogQuery(''); setCatalogSavedOnly(false); }} />
              </Surface>
            ) : catalogMatches.map(item => (
              <View key={item.id} style={{ paddingBottom: 18, gap: 10, borderBottomWidth: 1, borderColor: colors.line }}>
                <Row
                  title={labelCatalog(item.title)}
                  subtitle={`${labelCatalog(item.company)} · ${labelCatalog(item.kind)}`}
                  icon={Landmark}
                  onPress={() => { setCatalogChecks([]); setCatalogSelected(item); }}
                  last
                />
                <Type size={14} muted>{labelCatalog(item.summary)}</Type>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  <Action label={text('查看详情', 'View details')} onPress={() => { setCatalogChecks([]); setCatalogSelected(item); }} />
                  <Choice label={text('加入对比', 'Compare')} selected={catalogComparison.includes(item.id)} onPress={() => toggleCatalogComparison(item.id)} />
                  <Action kind="ghost" label={savedListings.includes(item.id) ? text('取消收藏', 'Unsave') : text('收藏', 'Save')} onPress={() => saveCatalogItem(item)} />
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* ==================== SECTION 3: INSURANCE (MOVED & STREAMLINED) ==================== */}
      {section === 'insurance' ? (
        <View style={{ gap: 18 }}>
          <Surface style={{ gap: 12, padding: 16 }}>
            <Input
              label={text('搜索险种或保障方向', 'Search coverage')}
              placeholder={text('如：医疗、重疾、意外、宠物、车险', 'Medical, critical illness, accident, pet, motor…')}
              value={insQuery}
              onChangeText={setInsQuery}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <PillButton label={text('全部', 'All')} selected={insGroup === 'all'} onPress={() => setInsGroup('all')} />
              {visibleInsuranceGroups.map(category => (
                <PillButton
                  key={category.id}
                  label={labelIns(category.title)}
                  badge={String(insuranceTypes.filter(item => item.group === category.id).length)}
                  selected={insGroup === category.id}
                  onPress={() => setInsGroup(curr => curr === category.id ? 'all' : category.id)}
                />
              ))}
              <PillButton
                label={insShowAllGroups ? text('收起企业险', 'Less') : text('更多企业/专项险', 'Business & more')}
                onPress={() => setInsShowAllGroups(v => !v)}
              />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
              <PillButton
                label={text('保障对比', 'Compare')}
                icon={GitCompareArrows}
                badge={`${insComparison.length}/3`}
                primary={insComparison.length >= 2}
                disabled={insComparison.length < 2}
                onPress={() => setInsComparing(true)}
              />
              <Type size={12} muted>{text(`${insuranceMatches.length} 项保障`, `${insuranceMatches.length} entries`)}</Type>
            </View>
          </Surface>

          {!insuranceMatches.length ? (
            <Surface style={{ gap: 10, padding: 16 }}>
              <Type size={14}>{text('没有匹配的险种，试试更短的关键词或其他分类。', 'No matches. Try a shorter query.')}</Type>
              <Action label={text('清除筛选', 'Reset filters')} onPress={() => { setInsQuery(''); setInsGroup('all'); }} />
            </Surface>
          ) : (
            <View style={{ gap: 14 }}>
              {insuranceGroups
                .filter(category => insuranceMatches.some(item => item.group === category.id))
                .map(category => (
                  <View key={category.id} style={{ gap: 10 }}>
                    <Type size={17} weight="600">{labelIns(category.title)}</Type>
                    {insuranceMatches.filter(item => item.group === category.id).map(item => (
                      <View key={item.id} style={{ borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, padding: 14, gap: 10 }}>
                        <Row
                          title={labelIns(item.title)}
                          subtitle={labelIns(item.coverage)}
                          onPress={() => setInsSelected(item)}
                          right={<ArrowUpRight size={17} color={colors.accent} />}
                          last
                        />
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                          <PillButton label={text('保障详情', 'Details')} onPress={() => setInsSelected(item)} />
                          <PillButton
                            label={insComparison.includes(item.id) ? text('已选对比', 'Selected') : text('加入对比', 'Compare')}
                            selected={insComparison.includes(item.id)}
                            onPress={() => toggleInsuranceCompare(item.id)}
                          />
                          <PillButton
                            label={text('AI 解读要点', 'AI Explain')}
                            icon={Sparkles}
                            disabled={handoffBusy}
                            onPress={() => void triggerAiAnalyze(
                              text(
                                `请结合以下保障方向，帮我拆解「${item.title[0]}」适合人群、核心核对条款和常见避坑点（不推荐具体在售产品）：\n保障方向：${item.coverage[0]}\n重点核对：${item.caution}`,
                                `Explain who "${item.title[1]}" fits, key terms to check, and common pitfalls (no specific product sales):\nCoverage: ${item.coverage[1]}\nConsiderations: ${item.caution}`,
                              ),
                            )}
                          />
                        </View>
                      </View>
                    ))}
                  </View>
                ))}
            </View>
          )}

          {/* Compact 3-step Buying Checklist & Official Sources */}
          <Surface style={{ gap: 10, padding: 16 }}>
            <Type size={15} weight="600">{text('投保前核心 3 步', '3 Key Steps Before Buying')}</Type>
            <Row title={text('01 盘点已有保障', '01 Review existing coverage')} subtitle={text('先核对医保、单位福利及已有保单，避免重复投保。', 'Check social insurance and existing policies first.')} />
            <Row title={text('02 核对条款与除外', '02 Check terms & exclusions')} subtitle={text('重点看保额、免赔额、等待期、医院范围与续保条件。', 'Compare limits, deductibles, waiting periods and renewal.')} />
            <Row title={text('03 官方如实告知', '03 Official disclosure')} subtitle={text('在保险公司官方渠道核验条款与如实告知，不在小Q提交病历或证件。', 'Verify terms and disclose accurately on official insurer channels.')} last />
            <Divider />
            <Type size={14} weight="600">{text('官方公开目录', 'Official Directories')}</Type>
            {insuranceSources.map((src, idx) => (
              <Row
                key={src.url}
                title={labelIns(src.title)}
                subtitle={new URL(src.url).hostname}
                right={<ArrowUpRight size={16} color={colors.accent} />}
                onPress={() => { setLinkError(false); setOutboundLink({ title: labelIns(src.title), url: src.url }); }}
                last={idx === insuranceSources.length - 1}
              />
            ))}
          </Surface>
        </View>
      ) : null}

      {/* ==================== SECTION 4: FINANCIAL FLASHES & NOTICES ==================== */}
      {section === 'flash' ? (
        <View style={{ gap: 16 }}>
          <Surface style={{ gap: 12, padding: 16 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <PillButton label={text('全部', 'All')} selected={flashFilter === 'all'} onPress={() => setFlashFilter('all')} />
              <PillButton label={text('财经电报', 'Telegraph')} selected={flashFilter === 'cls_telegraph'} onPress={() => setFlashFilter('cls_telegraph')} />
              <PillButton label={text('深交所公告', 'SZSE')} selected={flashFilter === 'szse_notice'} onPress={() => setFlashFilter('szse_notice')} />
              <PillButton label={text('上交所公告', 'SSE')} selected={flashFilter === 'sse_notice'} onPress={() => setFlashFilter('sse_notice')} />
              <PillButton
                label={text('仅看重要', 'Important')}
                icon={ShieldAlert}
                selected={importantOnly}
                onPress={() => setImportantOnly(v => !v)}
              />
            </View>
            <Input
              label={text('按标题、股票或主题过滤快讯', 'Filter flashes & notices')}
              value={flashKeyword}
              onChangeText={setFlashKeyword}
              placeholder={text('输入关键词，如 半导体、回购、分红、异常波动', 'Keyword, e.g. buyback, dividend')}
            />
            {flashes?.sourceErrors.length ? (
              <View style={{ gap: 4 }}>
                {flashes.sourceErrors.map(err => (
                  <Type key={err.source} size={12} muted>
                    {text(err.label[0], err.label[1])}
                    {text('：当前桌面浏览器预览受跨域限制暂不可用（原生端可正常读取）', ': unavailable in desktop browser preview due to CORS (available in native app)')}
                  </Type>
                ))}
              </View>
            ) : null}
          </Surface>

          {flashLoading && !flashes ? (
            <Surface style={{ alignItems: 'center', gap: 10, paddingVertical: 32 }}>
              <ActivityIndicator color={colors.accent} />
              <Type size={13} muted>{text('正在同步实时快讯与交易所公告…', 'Syncing flashes & exchange notices...')}</Type>
            </Surface>
          ) : flashError && !flashes ? (
            <Surface style={{ gap: 10 }}>
              <Type weight="600" color={colors.danger}>{text('快讯加载失败', 'Failed to load flashes')}</Type>
              <Action label={text('重试', 'Retry')} icon={RefreshCw} onPress={() => void loadFlashes(true)} />
            </Surface>
          ) : !filteredFlashes.length ? (
            <Surface style={{ padding: 20 }}>
              <Type size={13} muted>{text('当前筛选条件下暂无匹配的快讯或公告。', 'No flashes or notices match the filter.')}</Type>
            </Surface>
          ) : (
            <View style={{ gap: 12 }}>
              {filteredFlashes.map((item: FinancialFlashItem) => (
                <View
                  key={item.id}
                  style={{
                    padding: 16,
                    borderRadius: 16,
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: item.importance === 'high' ? colors.accent : colors.line,
                    gap: 10,
                  }}
                >
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                      <Tag accent={item.source === 'cls_telegraph'}>{text(item.sourceLabel[0], item.sourceLabel[1])}</Tag>
                      {item.importance === 'high' ? <Tag accent>{text('重点关注', 'Important')}</Tag> : null}
                      {item.tags.map(t => <Tag key={t}>{t}</Tag>)}
                    </View>
                    <Type size={12} mono muted>{item.publishedAtMinute}</Type>
                  </View>

                  <Type size={15} weight="500" selectable>{item.title}</Type>
                  {item.summary ? <Type size={13} muted selectable>{item.summary}</Type> : null}

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <PillButton
                      label={text('AI 解读', 'AI Interpret')}
                      icon={Sparkles}
                      disabled={handoffBusy}
                      onPress={() => void triggerAiAnalyze(buildFlashAnalysisDraft(item, locale))}
                    />
                    {item.url ? (
                      <PillButton
                        label={text('查看原文', 'Open Source')}
                        icon={ExternalLink}
                        onPress={() => {
                          setLinkError(false);
                          setOutboundLink({ title: item.title, url: item.url! });
                        }}
                      />
                    ) : (
                      <Tag>{text('原文链接：不清楚', 'Source URL: Unclear')}</Tag>
                    )}
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      ) : null}

      {/* Fund Comparison Sheet */}
      <Sheet visible={fundCompareOpen} wide title={text('基金横向对比', 'Fund Comparison')} onClose={() => setFundCompareOpen(false)}>
        <View style={{ flexDirection: phone ? 'column' : 'row', gap: 16 }}>
          {compareFunds.map(item => (
            <View key={item.code} style={{ flex: 1, minWidth: 0, padding: 14, borderRadius: 14, backgroundColor: colors.soft, gap: 8 }}>
              <Type size={16} weight="600">{item.name}</Type>
              <Tag accent>{item.code} · {item.riskLevel ?? u}</Tag>
              <Row title={text('单位净值', 'Unit NAV')} right={<Type mono>{formatNumOrUnclear(item.unitNav, locale, 4)}</Type>} />
              <Row title={text('近1月收益', '1M')} right={<Type mono>{formatPctOrUnclear(item.return1m, locale)}</Type>} />
              <Row title={text('近3月收益', '3M')} right={<Type mono>{formatPctOrUnclear(item.return3m, locale)}</Type>} />
              <Row title={text('近1年收益', '1Y')} right={<Type mono>{formatPctOrUnclear(item.return1y, locale)}</Type>} />
              <Row title={text('折后费率', 'Fee')} right={<Type mono>{item.discountFeeRate ?? u}</Type>} />
              <Row title={text('最新规模', 'Size')} right={<Type mono>{formatAmountOrUnclear(item.fundSizeCny, locale)}</Type>} />
              <Row title={text('基金经理', 'Manager')} right={<Type>{item.manager ?? u}</Type>} last />
            </View>
          ))}
        </View>
      </Sheet>

      {/* Original Finance Catalog Detail Sheet */}
      <Sheet visible={!!catalogSelected} title={catalogSelected ? labelCatalog(catalogSelected.title) : ''} onClose={() => setCatalogSelected(null)}>
        {catalogSelected ? (
          <>
            <Type weight="500">{labelCatalog(catalogSelected.company)}</Type>
            {renderCatalogDetails(catalogSelected)}
            <Type weight="500">{text('阅读准备清单', 'Reading checklist')}</Type>
            {catalogSelected.preparation.map((item, index) => (
              <Choice
                key={index}
                label={labelCatalog(item)}
                selected={catalogChecks.includes(String(index))}
                onPress={() => setCatalogChecks(curr => curr.includes(String(index)) ? curr.filter(v => v !== String(index)) : [...curr, String(index)])}
              />
            ))}
            <Row title={text('官方信息来源', 'Official source')} subtitle={catalogSelected.sourceTitle} last />
            <Type selectable size={12} muted>{catalogSelected.url}</Type>
            <Action
              icon={ExternalLink}
              label={text('查看官方信息', 'View official information')}
              onPress={() => {
                if (trustedSource(catalogSelected.url)) {
                  setLinkError(false);
                  setOutboundLink({ title: catalogSelected.sourceTitle, url: catalogSelected.url });
                  setCatalogSelected(null);
                }
              }}
            />
            <Action
              kind="secondary"
              label={savedListings.includes(catalogSelected.id) ? text('取消收藏', 'Unsave') : text('收藏此条目', 'Save this entry')}
              onPress={() => saveCatalogItem(catalogSelected)}
            />
          </>
        ) : null}
      </Sheet>

      {/* Original Finance Catalog Compare Sheet */}
      <Sheet visible={catalogComparing} wide title={text('公开信息对比', 'Compare public information')} onClose={() => setCatalogComparing(false)}>
        <View style={{ flexDirection: phone ? 'column' : 'row', gap: 20 }}>
          {catalogCompareItems.map(item => (
            <View key={item.id} style={{ flex: 1, minWidth: 0, gap: 10 }}>
              <Type size={18} weight="500">{labelCatalog(item.company)}</Type>
              <Type>{labelCatalog(item.title)}</Type>
              {renderCatalogDetails(item)}
            </View>
          ))}
        </View>
      </Sheet>

      {/* Insurance Detail Sheet */}
      <Sheet visible={!!insSelected} title={insSelected ? labelIns(insSelected.title) : ''} onClose={() => setInsSelected(null)}>
        {insSelected ? (
          <>
            {renderInsuranceDetails(insSelected)}
            <Action
              label={insComparison.includes(insSelected.id) ? text('移出对比', 'Remove from compare') : text('加入对比', 'Add to compare')}
              onPress={() => toggleInsuranceCompare(insSelected.id)}
            />
          </>
        ) : null}
      </Sheet>

      {/* Insurance Comparison Sheet */}
      <Sheet visible={insComparing} wide title={text('保障方向对比', 'Coverage comparison')} onClose={() => setInsComparing(false)}>
        <Type size={13} muted>{text('按保障目的对比，不代表产品优劣或购买建议。', 'Compare coverage purposes; not a product ranking.')}</Type>
        {insuranceTypes.filter(item => insComparison.includes(item.id)).map(item => (
          <View key={item.id} style={{ gap: 8 }}>
            <Type size={18} weight="600">{labelIns(item.title)}</Type>
            {renderInsuranceDetails(item)}
          </View>
        ))}
        <Action kind="secondary" label={text('清空对比', 'Clear comparison')} onPress={() => { setInsComparison([]); setInsComparing(false); }} />
      </Sheet>

      {/* Outbound Link Confirmation Sheet */}
      <Sheet visible={!!outboundLink} title={text('打开外部公开来源', 'Open External Source')} onClose={() => setOutboundLink(null)}>
        {outboundLink ? (
          <>
            <Type weight="500">{outboundLink.title}</Type>
            <Type size={12} mono muted selectable>{outboundLink.url}</Type>
            <Type size={13} muted>{text('即将离开小Q前往第三方公开页面，不会自动登录、提交资料或发起交易。', 'You are leaving Q for a public third-party page. No login or transaction is performed.')}</Type>
            {linkError ? <Type size={13} color={colors.danger}>{text('无法打开该链接，请复制后在浏览器访问。', 'Unable to open link.')}</Type> : null}
            <Action label={text('继续打开', 'Continue')} icon={ExternalLink} onPress={() => void openExternal()} />
            <Action label={text('返回', 'Back')} kind="ghost" onPress={() => setOutboundLink(null)} />
          </>
        ) : null}
      </Sheet>
    </Page>
  );
}
