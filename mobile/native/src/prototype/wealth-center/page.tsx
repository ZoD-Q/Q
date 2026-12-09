import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import Svg, { G, Line, Rect, Text as SvgText } from 'react-native-svg';
import { ArrowUpRight, Eye, EyeOff, Sparkles } from 'lucide-react-native';
import { Action, Choice, Input, Page, Row, Sheet, Tag, Type, useDesign } from '../design';
import {
  DEMO_NOTE, DEPOSIT_MV, DISCLAIMER, FUND_MV, HOLD_COST, HOLD_MV, HOLD_PNL, holdings, marketFunds, fundCats,
  shelfItems, SIM_START_NAV, trustedExternalUrl, savingsGoal, marketMood, featuredProducts,
  type Copy, type FeaturedProduct, type MarketFund, type ShelfItem, type ShelfRiskGroup, type WealthHolding,
} from './catalog';
import {
  filterFunds, filterShelf, nextCandle, predictCandles, RISK_LABEL, seedCandles, sliceWindow, todayPct, todayPnl, type Candle,
} from './core';
import { listings as catalogListings, type Listing } from '../financial-catalog/catalog';
import {
  insuranceTypes, groups as insuranceGroups, groupInsurers, trustedOutboundUrl as trustedInsuranceOutbound,
  regClasses, regSubLabels, formTags, sources as insuranceSources,
} from '../insurance/catalog';

type PageKey = 'overview' | 'perf' | 'holdings' | 'funds' | 'protection' | 'ai' | 'shelf' | 'settings';
const tabs: readonly { id: PageKey; title: Copy }[] = [
  { id: 'overview', title: ['总览', 'Overview'] }, { id: 'perf', title: ['收益风险', 'Risk & return'] },
  { id: 'holdings', title: ['持仓', 'Holdings'] }, { id: 'funds', title: ['基金', 'Funds'] },
  { id: 'protection', title: ['保障', 'Protection'] }, { id: 'ai', title: ['AI 助手', 'Assistant'] },
  { id: 'shelf', title: ['我的', 'Mine'] }, { id: 'settings', title: ['设置', 'Settings'] },
];
const shelfRisks: readonly { id: ShelfRiskGroup | 'all'; title: Copy }[] = [
  { id: 'all', title: ['全部风险', 'All risk'] }, { id: 'stable', title: ['稳健 R1–R2', 'Stable'] },
  { id: 'balanced', title: ['平衡 R3', 'Balanced'] }, { id: 'aggressive', title: ['进取 R4–R5', 'Aggressive'] },
];
const shelfTerms: readonly { id: 'all' | 'live' | 'short' | 'long'; title: Copy }[] = [
  { id: 'all', title: ['全部期限', 'All terms'] }, { id: 'live', title: ['活期', 'Liquid'] }, { id: 'short', title: ['短期', 'Short'] }, { id: 'long', title: ['长期', 'Long'] },
];
const chartHorizons: readonly { id: string; title: Copy; horizon: number }[] = [
  { id: '1h', title: ['未来1小时', 'Next 1h'], horizon: 20 },
  { id: '3h', title: ['未来3小时', 'Next 3h'], horizon: 60 },
];
const HISTORY_COUNT = 40;
const UP_RED = '#c73a3a', DOWN_GREEN = '#1e8a5e';
const money = (value: number) => `¥${value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const clock = () => new Date().toTimeString().slice(0, 8);
/** Deterministic RNG so memoised forecasts do not depend on Math.random. */
function seededRng(seed: string): () => number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) hash = Math.imul(hash ^ seed.charCodeAt(index), 16777619);
  let state = hash >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}

function CandleChart({ candles, price, count = HISTORY_COUNT, horizon = 0, chartKey = '' }: { candles: Candle[]; price: number; count?: number; horizon?: number; chartKey?: string }) {
  const [selected, setSelected] = useState<number | null>(null);
  const { text } = useDesign();
  const history = sliceWindow(candles, count);
  const priceKey = price.toFixed(6);
  const predicted = useMemo(
    () => predictCandles(price, horizon, seededRng(`${chartKey}:${priceKey}:${horizon}:${count}`)),
    [price, priceKey, horizon, count, chartKey],
  );
  const all = [...history, ...predicted];
  let min = Infinity, max = -Infinity, maxVol = 0;
  for (const candle of all) { if (candle.l < min) min = candle.l; if (candle.h > max) max = candle.h; if (candle.vol > maxVol) maxVol = candle.vol; }
  const span = max - min || 1;
  const W = 280, padT = 8, priceH = 84, volTop = priceH + 14, volH = 34;
  const H = volTop + volH + 6;
  const y = (value: number) => padT + (max - value) / span * (priceH - padT);
  const step = W / all.length, bw = Math.max(2, step * 0.62);
  const upColor = '#0ecb81', downColor = '#f6465d';
  const sel = selected === null || selected >= all.length ? history.length - 1 : selected;
  const selCandle = all[sel];
  const selIsPred = sel >= history.length;
  const selLabel = selIsPred ? text(`预测 +${(sel - history.length + 1) * 3} 分钟`, `Forecast +${(sel - history.length + 1) * 3} min`) : text(`T-${history.length - 1 - sel} 分钟`, `T-${history.length - 1 - sel} min`);
  const lastY = y(price);
  const lastUp = price >= history[history.length - 1].o;
  const gridY = [padT + (priceH - padT) * 0.2, padT + (priceH - padT) * 0.5, padT + (priceH - padT) * 0.8];
  const gridPrices = gridY.map(gridValue => (max - (gridValue - padT) / (priceH - padT) * span).toFixed(4));
  return (
    <View style={{ backgroundColor: '#171b26', borderRadius: 12, padding: 8, gap: 4 }}>
      <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
        <Type size={10} style={{ color: '#d1d4dc' }}>{selLabel} · {text('开', 'O')} <Type weight="600" style={{ color: selCandle.c >= selCandle.o ? upColor : downColor }}>{selCandle.o.toFixed(4)}</Type></Type>
        <Type size={10} style={{ color: '#d1d4dc' }}>{text('高', 'H')} <Type weight="600" style={{ color: upColor }}>{selCandle.h.toFixed(4)}</Type></Type>
        <Type size={10} style={{ color: '#d1d4dc' }}>{text('低', 'L')} <Type weight="600" style={{ color: downColor }}>{selCandle.l.toFixed(4)}</Type></Type>
        <Type size={10} style={{ color: '#d1d4dc' }}>{text('收', 'C')} <Type weight="600" style={{ color: selCandle.c >= selCandle.o ? upColor : downColor }}>{selCandle.c.toFixed(4)}</Type></Type>
        <Type size={10} style={{ color: '#d1d4dc' }}>{text('量', 'VOL')} <Type weight="600" style={{ color: '#848e9c' }}>{selCandle.vol}M</Type></Type>
      </View>
      <Svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H + 10} accessibilityRole="image" accessibilityLabel="净值K线与成交量，含AI模拟预测区">
        <Rect x={(history.length * step).toFixed(1)} y={padT} width={(all.length * step - history.length * step).toFixed(1)} height={H - padT - 4} fill="#3b82f6" opacity={0.08} />
        {gridY.map((gridValue, index) => <Line key={`g${index}`} x1={0} y1={gridValue} x2={W - 46} y2={gridValue} stroke="#2a2e39" strokeWidth={0.6} />)}
        {gridPrices.map((gridPrice, index) => <SvgText key={`p${index}`} x={W - 44} y={gridY[index] + 3} fontSize={7.5} fill="#848e9c">{gridPrice}</SvgText>)}
        <Line x1={history.length * step} y1={padT} x2={history.length * step} y2={volTop + volH} stroke="#3b82f6" strokeWidth={0.8} strokeDasharray="3 3" />
        {all.map((candle, index) => {
          const cx = index * step + step / 2;
          const isPred = index >= history.length;
          const color = candle.c >= candle.o ? upColor : downColor;
          const yO = y(candle.o), yC = y(candle.c);
          const top = Math.min(yO, yC), height = Math.max(1, Math.abs(yO - yC));
          const volH2 = Math.max(1.5, candle.vol / (maxVol || 1) * volH);
          return (
            <G key={index} opacity={isPred ? 0.45 : 1}>
              <Line x1={cx} y1={y(candle.h)} x2={cx} y2={y(candle.l)} stroke={color} strokeWidth={0.9} />
              <Rect x={cx - bw / 2} y={top} width={bw} height={height} fill={color} />
              <Rect x={cx - bw / 2} y={volTop + volH - volH2} width={bw} height={volH2} fill={color} opacity={0.55} />
            </G>
          );
        })}
        {selected !== null && selected < all.length ? <Line x1={selected * step + step / 2} y1={padT} x2={selected * step + step / 2} y2={volTop + volH} stroke="#f0b90b" strokeWidth={0.7} /> : null}
        <Line x1={0} y1={lastY} x2={W - 46} y2={lastY} stroke={lastUp ? upColor : downColor} strokeWidth={0.7} strokeDasharray="4 3" />
        <Rect x={W - 44} y={Math.max(2, lastY - 8)} width={44} height={16} fill={lastUp ? upColor : downColor} rx={2} />
        <SvgText x={W - 22} y={Math.max(12, lastY + 3.5)} textAnchor="middle" fontSize={9} fontWeight={700} fill="#ffffff">{price.toFixed(4)}</SvgText>
        <Line x1={0} y1={volTop - 6} x2={W} y2={volTop - 6} stroke="#2a2e39" strokeWidth={0.6} />
        <SvgText x={2} y={volTop + 8} fontSize={7.5} fill="#848e9c">VOL</SvgText>
      </Svg>
      {all.map((candle, index) => (
        <Pressable key={`hit${index}`} accessibilityRole="button" accessibilityLabel={text(`选中第 ${index + 1} 根蜡烛`, `Select candle ${index + 1}`)} onPress={() => setSelected(index)}
          style={{ position: 'absolute', left: (index * (280 / all.length)).toString() + '%', top: 30, width: `${100 / all.length}%`, height: H - 30 }} />
      ))}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <Type size={9} style={{ color: '#848e9c' }}>{text('蓝色区 = AI 模拟预测（每根≈3分钟）· 点击蜡烛看数据', 'Blue zone = AI simulated forecast (~3 min per candle) · tap a candle')}</Type>
        <Type size={9} style={{ color: '#848e9c' }}>{text('币安风格 · 绿涨红跌', 'Binance style · green up')}</Type>
      </View>
    </View>
  );
}

export function WealthCenterPage({ onOpenDataService, onOpenChat }: { onOpenDataService?: () => void; onOpenChat?: () => void }) {
  const { text, colors } = useDesign();
  const [page, setPage] = useState<PageKey>('overview');
  const [market, setMarket] = useState(() => {
    const seeded = seedCandles(120, SIM_START_NAV);
    return { candles: seeded.candles, price: seeded.price, dayOpen: seeded.candles[Math.max(0, seeded.candles.length - 30)].o };
  });
  const [detailMarkets, setDetailMarkets] = useState<Record<string, { candles: Candle[]; price: number }>>({});
  const [detail, setDetail] = useState<FeaturedProduct | null>(null);
  const [catalogItem, setCatalogItem] = useState<Listing | null>(null);
  useEffect(() => {
    const timer = setInterval(() => {
      setMarket(state => {
        const step = nextCandle(state.price);
        const candles = state.candles.length > 160 ? [...state.candles.slice(1), step.candle] : [...state.candles, step.candle];
        return { ...state, candles, price: step.price };
      });
      setDetailMarkets(current => {
        const active = detail;
        const series = active ? current[active.name] : undefined;
        if (!active || !series) return current;
        const detailStep = nextCandle(series.price);
        const candles = series.candles.length > 120 ? [...series.candles.slice(1), detailStep.candle] : [...series.candles, detailStep.candle];
        return { ...current, [active.name]: { candles, price: detailStep.price } };
      });
    }, 1600);
    return () => clearInterval(timer);
  }, [detail]);
  const price = market.price;
  const dayOpen = market.dayOpen;
  const pct = todayPct(price, dayOpen);
  const pnl = todayPnl(price, dayOpen);
  const totalNow = HOLD_MV + pnl;
  const [fundCat, setFundCat] = useState<'all' | MarketFund['cat']>('all');
  const [shelfRisk, setShelfRisk] = useState<ShelfRiskGroup | 'all'>('all');
  const [shelfTerm, setShelfTerm] = useState<'all' | 'live' | 'short' | 'long'>('all');
  const [aiLog, setAiLog] = useState<[string, string][]>([]);
  const [aiInput, setAiInput] = useState('');
  const [outbound, setOutbound] = useState<{ title: string; url: string } | null>(null);
  const [linkError, setLinkError] = useState(false);
  const [riskSheet, setRiskSheet] = useState(false);
  const [expandedInsurance, setExpandedInsurance] = useState<string | null>(null);
  const [switches, setSwitches] = useState({ advisory: true, market: true, usage: false });
  const [hideAssets, setHideAssets] = useState(false);
  const [chartHorizon, setChartHorizon] = useState(20);
  const openDetail = (item: FeaturedProduct) => {
    setDetailMarkets(current => {
      if (current[item.name]) return current;
      const seeded = seedCandles(40, item.simStart ?? SIM_START_NAV);
      return { ...current, [item.name]: { candles: seeded.candles, price: seeded.price } };
    });
    setDetail(item);
  };
  const allowedUrls = useMemo(() => [
    ...holdings.map(item => item.official).filter((url): url is string => Boolean(url)),
    ...marketFunds.map(fund => `https://${fund.host}`),
    ...featuredProducts.map(item => item.official).filter((url): url is string => Boolean(url)),
    ...insuranceSources.map(source => source.url),
    ...Object.values(groupInsurers).flat().map(ref => ref.url),
    ...catalogListings.map(item => item.url),
  ], []);
  const financeCatalog = useMemo(() => catalogListings.filter(item => item.category === 'finance'), []);
  const openOutbound = async () => {
    if (!outbound || !(trustedExternalUrl(outbound.url, allowedUrls) || trustedInsuranceOutbound(outbound.url))) { setLinkError(true); return; }
    try { await Linking.openURL(outbound.url); setOutbound(null); }
    catch { setLinkError(true); }
  };
  const gotoOutbound = (title: string, url: string) => { setLinkError(false); setOutbound({ title, url }); };
  const aiAnswer = (question: string): string => {
    const has = (...words: string[]) => words.some(word => question.includes(word));
    const overviewLine = () => text(`当前概览：总资产 ${money(totalNow)} · 今日${pnl >= 0 ? '+' : ''}${money(pnl)} · 组合 R2（模拟）。`, `Overview: total ${money(totalNow)}, today ${pnl >= 0 ? '+' : ''}${money(pnl)}, portfolio R2 (simulated).`);
    if (has('你好', '在吗', '你是谁', 'hi', 'hello', '您好')) return text('我是小Q，你的理财助手。可以问我收益、持仓、风险、到期、四笔钱配置、保障规划，也可以问理财知识（比如「什么是最大回撤」「定投是什么」）。以下回答均为信息整理，不构成投资建议。', 'I am Q, your wealth assistant. Ask me about returns, holdings, risk, maturities, the four-pocket framework or protection, or concepts like max drawdown. Information only — not investment advice.');
    if (has('谢谢', '感谢', 'thanks')) return text('不客气！有其他理财问题随时问我。', 'You are welcome!');
    if (has('总资产', '多少钱', '资产多少', '身家', '净资产')) return text(`总资产 ${money(totalNow)}（实时模拟）：基金约 ${money(FUND_MV + pnl * 0.6)}、存款 ${money(DEPOSIT_MV)}。点「总览」可看分布明细。`, `Total ${money(totalNow)} (live demo): funds about ${money(FUND_MV + pnl * 0.6)}, deposits ${money(DEPOSIT_MV)}. See the overview for the breakdown.`);
    if (has('收益', '赚', '亏', '盈利', '涨了', '表现')) return text(`今日权益 ${pnl >= 0 ? '+' : ''}${money(pnl)}；近 7 日 +¥312.40、近 30 日 +¥1,086.75、累计 +¥4,281.53（模拟）。历史不代表未来表现。`, `Today ${pnl >= 0 ? '+' : ''}${money(pnl)}; last 7 days +¥312.40, last 30 days +¥1,086.75 (simulated). Past performance does not predict the future.`);
    if (has('持仓', '持有什么', '买了什么', '仓位')) return text(`你持有 ${holdings.length} 笔（模拟）：` + holdings.map(item => `${item.name} ${money(item.mv)}`).join('、') + '。点「持仓」页可看全字段与官方办理入口。', `${holdings.length} demo positions; see the Holdings tab for details and official channels.`);
    if (has('到期')) return text('3 个月定存（演示）¥35,000 将于 2027-02-14 到期，其余持仓为活期或开放式，无近期到期安排。', 'The demo deposit (¥35,000) matures on 2027-02-14; other holdings are liquid or open-ended.');
    if (has('风险', '稳不稳', '稳吗', '波动')) return text('组合以 R1–R2 资产为主（货币类约占一半），整体约 R2（中低）；近一年最大回撤 -0.8%，波动率 2.1%（模拟）。风险匹配自评 R2。', 'Dominated by R1–R2 assets; overall about R2 with -0.8% max drawdown (simulated). Matches your self-assessed R2.');
    if (has('定投', '每月投')) return text('定投是固定时间、固定金额投入的方式，可平滑买入成本（公开知识）。演示中你的旅行基金目标按每月 ¥2,000 定投，进度 68%。是否定投需结合你的现金流与目标，不构成投资建议。', 'Dollar-cost averaging spreads entry prices (public knowledge). Your demo travel goal invests ¥2,000 monthly at 68%. Not investment advice.');
    if (has('四笔钱', '怎么分', '分配', '配置')) return text('一般性框架：活钱管流动性（货币类）、稳健理财打底（短债/存款）、长期投资追求增长（均衡类）、保险保障兜底风险。你的当前分布可看总览页的持仓速览与分布数据；该框架仅为公开知识整理，不构成投资建议。', 'A common framework: liquid cash for liquidity, stable assets as the base, long-term funds for growth, and insurance as protection. See the mix on the overview. Public knowledge only — not investment advice.');
    if (has('保障', '保险', '重疾', '医疗险', '意外险')) return text('保障是第四笔钱。建议先在「保障」页按方向核对目录（重疾/医疗/意外是常用自查起点），再前往承保公司官方渠道投保；小Q不代办投保、不收款，以下内容不构成投保建议。', 'Protection is the fourth pocket. Start by verifying the catalogue on the Protection tab (critical illness, medical and accident are common starting points), then apply on insurers\' official channels. Q places no applications; this is not insurance advice.');
    if (has('货币', '现金宝', '活期理财', '零钱')) return text('货币类基金主要投资短期货币工具，流动性好、波动低，适合放活钱；货币基金不是银行存款，不保证收益（公开知识）。你持有的 000009、003003 属于此类，「基金」页有更多列举。', 'Money market funds invest in short-term instruments — liquid, low volatility, not deposits (public knowledge). Your 000009 and 003003 belong here; more listings on the Funds tab.');
    if (has('债券', '债基', '短债')) return text('债券基金主要投资债券，波动通常高于货币类、低于股票类（公开知识）。你的组合中「稳健短债（示例）」属于此类，R2。', 'Bond funds sit between money-market and equity volatility (public knowledge). Your demo short-bond entry is R2.');
    if (has('指数', 'etf', '沪深300', '股票', '偏股')) return text('指数基金跟踪特定指数（如沪深300），费率通常较低、波动较大，属 R4（公开知识）。「基金」页的指数类条目为列举示例，非推荐；购买前需完成正式风险测评。', 'Index funds track an index with lower fees and higher volatility (R4, public knowledge). Fund tab entries are listings, not recommendations.');
    if (has('qdii', '港股', '海外', '美元')) return text('QDII 基金投资境外市场（如恒生指数成分），除市场波动外还含汇率风险（公开知识）。申购与赎回时效一般更长，具体以产品文件为准。', 'QDII funds invest overseas and add currency risk; settlement times are longer (public knowledge).');
    if (has('买什么', '推荐', '哪个好', '值得买')) return text('小Q不做产品推荐（合规红线）。我可以帮你看组合风险、收益、到期安排，或在「基金」页按类别浏览公开资料列举——选择需结合你的目标与风险承受能力。', 'Q makes no product recommendations. I can show your risk, returns and maturities, or the fund listings — choices are yours.');
    if (has('基准', '业绩基准', '年化')) return text('业绩基准是产品设立时参考的收益目标区间，不代表承诺收益；年化收益率是把区间收益折算成一年的口径（公开知识）。列表里的数字均为基准区间，历史不代表未来。', 'A benchmark is a reference range, not a promise; annualized figures are annualized windows (public knowledge).');
    if (has('回撤')) return text('最大回撤是区间内从最高点到其后最低点的最大跌幅，用于衡量下行风险。你的组合近一年最大回撤为 -0.8%（模拟数据）。', 'Max drawdown is the largest peak-to-trough decline in a period, measuring downside risk. Your portfolio shows -0.8% over the past year (simulated).');
    if (has('费率', '手续费', '费用', '申购费')) return text('费率以各产品法律文件与销售渠道公示为准，小Q不固化费率数字。一般来说货币类费率最低，指数类低于主动管理类（公开知识）。', 'Fees follow each product\'s documents; Q does not fix rates. Money-market fees are usually lowest (public knowledge).');
    if (has('赎回', '卖出', '取出', '提现')) return text('赎回在基金管理人直销或持牌销售机构完成，小Q不代办交易。货币类通常 T+1 到账，定存需到期支取（公开知识，具体以产品文件为准）。', 'Redemptions happen via the manager or licensed distributors; Q places no trades.');
    if (has('温度', '市场', '行情')) return text(`市场温度 62°（中性偏暖，模拟指标，非官方数据）。可在「行情数据」按次查询币种快照与公司公告（¥0.05 起）。`, `Mood 62° (neutral-warm, simulated). Use the data service for per-use quotes and filings from ¥0.05.`);
    return `${overviewLine()} ${text('我暂时没完全理解这个问题。我擅长回答：收益、持仓、风险、到期、四笔钱、保障规划，以及理财知识（最大回撤、定投、业绩基准、货币基金、ETF、QDII 等）。', 'I did not fully follow that. I am good with returns, holdings, risk, maturities, four-pocket allocation, protection and concepts like max drawdown.')}`;
  };
  const ask = (question: string) => { if (question.trim()) setAiLog(current => [...current, [question.trim(), aiAnswer(question.trim())] as [string, string]].slice(-8)); };

  const chartHorizonTitle = chartHorizons.find(item => item.horizon === chartHorizon)!.title;
  const priceKey = price.toFixed(6);
  const predCandles = useMemo(() => predictCandles(price, chartHorizon, seededRng(`pred:${priceKey}:${chartHorizon}`)), [price, priceKey, chartHorizon]);
  const predEnd = predCandles[predCandles.length - 1].c;
  const predChange = (predEnd / price - 1) * 100;
  const quickEntries: { key: string; icon: string; title: Copy; onPress: () => void }[] = [
    { key: 'cash', icon: '💰', title: ['现金宝', 'Cash'], onPress: () => openDetail(featuredProducts[0]) },
    { key: 'funds', icon: '📈', title: ['基金', 'Funds'], onPress: () => setPage('funds') },
    { key: 'term', icon: '🏦', title: ['定期理财', 'Term'], onPress: () => setPage('shelf') },
    { key: 'protect', icon: '🛡', title: ['保障', 'Protect'], onPress: () => setPage('protection') },
    { key: 'data', icon: '📊', title: ['行情数据', 'Data'], onPress: () => { if (onOpenDataService) onOpenDataService(); } },
    { key: 'ai', icon: '🤖', title: ['小Q助手', 'Assistant'], onPress: () => setPage('ai') },
    { key: 'perf', icon: '🧭', title: ['收益风险', 'Risk'], onPress: () => setPage('perf') },
    { key: 'hold', icon: '📋', title: ['持仓', 'Holdings'], onPress: () => setPage('holdings') },
  ];
  const productCard = (item: FeaturedProduct) => (
    <Pressable key={item.name} accessibilityRole="button"
      accessibilityLabel={text(`${item.name}，近一年业绩基准 ${item.bench}，查看走势与数据`, `${item.name}, 1Y benchmark ${item.bench}, view trend and data`)}
      onPress={() => openDetail(item)}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.line, opacity: pressed ? 0.7 : 1 })}>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Type weight="600" size={14}>{item.name}</Type>
          {item.code !== '—' ? <Tag>{item.code}</Tag> : null}
          <Tag accent={item.risk === 'R1' || item.risk === 'R2'}>{RISK_LABEL[item.risk]}</Tag>
        </View>
        <Type size={11} muted>{item.org} · {item.term} · {text('起投', 'From')} {item.min}{item.official ? '' : text(' · 示例类别', ' · demo')}</Type>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Type selectable weight="600" size={17} style={{ color: /%/.test(item.bench) ? UP_RED : colors.ink }}>{item.bench}</Type>
        <Type size={10} muted>{text('近一年业绩基准 · 点看走势', '1Y benchmark · tap for trend')}</Type>
      </View>
    </Pressable>
  );
  const detailView = () => {
    const item = detail!;
    const series = detailMarkets[item.name];
    const detailPrice = series?.price ?? item.simStart ?? SIM_START_NAV;
    const detailCandles = series?.candles ?? [];
    const window = sliceWindow(detailCandles, 30);
    const first = window[0]?.o ?? detailPrice;
    const detailChange = first > 0 ? (detailPrice / first - 1) * 100 : 0;
    return <>
      <Action kind="ghost" label={text('← 返回', '← Back')} onPress={() => setDetail(null)} />
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Type size={20} weight="600">{item.name}</Type>
          <Tag accent={item.risk === 'R1' || item.risk === 'R2'}>{RISK_LABEL[item.risk]}</Tag>
          {item.code !== '—' ? <Tag>{item.code}</Tag> : null}
        </View>
        <Type size={12} muted selectable>{item.org} · {item.term} · {text('起投', 'From')} {item.min} · {text('公开资料核对', 'Reviewed')} 2026-11-05</Type>
      </View>
      <View style={{ gap: 8, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <Type weight="600" size={14}>{text('净值走势 · 实时（模拟）', 'NAV candles · live (demo)')}</Type>
          <Type size={10} muted>{clock()}</Type>
        </View>
        <CandleChart key={item.name} candles={detailCandles} price={detailPrice} count={30} chartKey={item.name} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 18 }}>
          <View><Type size={11} muted>{text('当前净值', 'NAV')}</Type><Type selectable weight="600">{detailPrice.toFixed(4)}</Type></View>
          <View><Type size={11} muted>{text('区间涨跌', 'Period change')}</Type><Type selectable weight="600" style={{ color: detailChange >= 0 ? UP_RED : DOWN_GREEN }}>{detailChange >= 0 ? '+' : ''}{detailChange.toFixed(2)}%</Type></View>
          <View><Type size={11} muted>{text('近一年业绩基准', '1Y benchmark')}</Type><Type selectable weight="600" style={{ color: UP_RED }}>{item.bench}</Type></View>
          <Type size={10} muted>{text('基准非承诺收益 · 红涨绿跌', 'Benchmark is not a promise · red up, green down')}</Type>
        </View>
      </View>
      <View style={{ gap: 8, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.line }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <View><Type size={11} muted>{text('管理人 / 类别', 'Manager')}</Type><Type selectable weight="500">{item.org}</Type></View>
          <View><Type size={11} muted>{text('期限', 'Term')}</Type><Type selectable weight="500">{item.term}</Type></View>
          <View><Type size={11} muted>{text('起投', 'Minimum')}</Type><Type selectable weight="500">{item.min}</Type></View>
        </View>
        {item.official
          ? <Action icon={ArrowUpRight} label={text(`前往${item.org}官方申购入口`, `${item.org} official subscription entry`)} onPress={() => gotoOutbound(item.org, item.official!)} />
          : <Type size={12} muted>{text('示例类别，用于流程演示；实际投资请通过持牌销售机构办理。', 'Demo category; invest via licensed distributors.')}</Type>}
      </View>
      <Type size={12} muted>{text('走势为模拟数据，仅展示页面能力；业绩基准非承诺收益。申购在管理人直销或持牌销售机构完成，小Q不代销、不代收款。', 'The trend is simulated to demonstrate the page; benchmarks are not promised returns. Subscriptions happen via the manager or licensed distributors; Q neither distributes funds nor collects payments.')}</Type>
    </>;
  };
  const overview = () => <>
    <View style={{ gap: 12, padding: 20, borderRadius: 20, backgroundColor: colors.accentBg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Sparkles size={20} color={colors.accent} strokeWidth={1.6} /><Type size={13} muted>{text('总资产（模拟）', 'Total assets (demo)')}</Type></View>
        <Pressable accessibilityRole="button" accessibilityLabel={text('隐藏或显示资产', 'Toggle asset visibility')} onPress={() => setHideAssets(value => !value)} style={{ padding: 6 }}>
          {hideAssets ? <EyeOff size={18} color={colors.accent} /> : <Eye size={18} color={colors.accent} />}
        </Pressable>
      </View>
      <Type selectable size={34} weight="600" style={{ letterSpacing: -1 }}>{hideAssets ? '¥ ✽✽✽,✽✽✽.✽✽' : money(totalNow)}</Type>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 22 }}>
        <View><Type size={11} muted>{text('今日盈亏', "Today's P&L")}</Type><Type selectable weight="600" style={{ color: pnl >= 0 ? UP_RED : DOWN_GREEN }}>{hideAssets ? '✽✽✽' : `${pnl >= 0 ? '+' : ''}${money(pnl)}`}</Type></View>
        <View><Type size={11} muted>{text('累计收益', 'Cumulative')}</Type><Type selectable weight="600" style={{ color: UP_RED }}>{hideAssets ? '✽✽✽' : `+${money(HOLD_PNL + 3281.53)}`}</Type></View>
        <View><Type size={11} muted>{text('持仓数', 'Positions')}</Type><Type weight="600">{holdings.length}</Type></View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Tag accent>{text(`市场温度 ${marketMood.temperature}° · ${marketMood.label[0]}`, `Mood ${marketMood.temperature}° · ${marketMood.label[1]}`)}</Tag>
        <Tag>{text(savingsGoal.title[0], savingsGoal.title[1])} {Math.round(savingsGoal.progress * 100)}%</Tag>
        <Tag>{text('模拟账本', 'Demo ledger')}</Tag>
      </View>
      <Type size={11} muted>{text(`统计口径：市值按最新净值/本金估算。实时更新于 ${clock()}。`, `Market value follows the latest estimates. Live at ${clock()}.`)}</Type>
    </View>
    <View style={{ gap: 8, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Type weight="600" size={14}>{text('组合净值 · 实时', 'Portfolio NAV · live')}</Type>
        <Type size={10} muted>{text('标的：基金部分 · 红涨绿跌', 'Fund part · red up, green down')}</Type>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {chartHorizons.map(item => <Choice key={item.id} label={text(item.title[0], item.title[1])} selected={chartHorizon === item.horizon} onPress={() => setChartHorizon(item.horizon)} />)}
      </View>
      <CandleChart key={`ov-${chartHorizon}`} candles={market.candles} price={price} count={HISTORY_COUNT} horizon={chartHorizon} chartKey={`ov-${chartHorizon}`} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 18 }}>
        <View><Type size={11} muted>{text('当前净值', 'NAV')}</Type><Type selectable weight="600">{price.toFixed(4)}</Type></View>
        <View><Type size={11} muted>{text('今日涨跌', 'Change today')}</Type><Type selectable weight="600" style={{ color: pct >= 0 ? UP_RED : DOWN_GREEN }}>{pct >= 0 ? '+' : ''}{pct.toFixed(2)}%</Type></View>
        <View><Type size={11} muted>{text(`AI 预测 · 未来${chartHorizonTitle[0].replace('未来', '')}`, `AI forecast · ${chartHorizonTitle[1]}`)}</Type><Type selectable weight="600" style={{ color: predChange >= 0 ? UP_RED : DOWN_GREEN }}>{predChange >= 0 ? '+' : ''}{predChange.toFixed(2)}%</Type></View>
      </View>
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {quickEntries.map(entry => (
        <Pressable key={entry.key} accessibilityRole="button" accessibilityLabel={text(entry.title[0], entry.title[1])} onPress={entry.onPress}
          style={({ pressed }) => ({ flexGrow: 1, flexBasis: '23%', minWidth: 72, alignItems: 'center', gap: 4, paddingVertical: 10, borderRadius: 12, backgroundColor: colors.soft, opacity: pressed ? 0.7 : 1 })}>
          <Type size={17}>{entry.icon}</Type>
          <Type size={11}>{text(entry.title[0], entry.title[1])}</Type>
        </Pressable>
      ))}
    </View>
    <View style={{ gap: 6, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.line }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <View><Type size={11} muted>{text('持有金额', 'Held')}</Type><Type selectable weight="600">{hideAssets ? '✽✽✽' : money(HOLD_MV)}</Type></View>
        <View><Type size={11} muted>{text('持仓收益', 'Holding P&L')}</Type><Type selectable weight="600" style={{ color: HOLD_PNL >= 0 ? UP_RED : DOWN_GREEN }}>{hideAssets ? '✽✽✽' : `+${money(HOLD_PNL)}`}</Type></View>
        <View><Type size={11} muted>{text('四笔钱分布', 'Mix')}</Type><Type selectable weight="600">{text(`基金 ${(((FUND_MV + pnl) / (HOLD_MV + pnl)) * 100).toFixed(0)}% · 存款 ${((DEPOSIT_MV / (HOLD_MV + pnl)) * 100).toFixed(0)}%`, 'Funds / deposits')}</Type></View>
      </View>
      <Action kind="ghost" label={text('查看全部持仓 →', 'All holdings →')} onPress={() => setPage('holdings')} />
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <Tag accent>{text('风险匹配 ✓ R2=R2', 'Risk match ✓ R2=R2')}</Tag>
      <Tag>{text('集中度合理 · 最高货币类 28.6%', 'Concentration ok · top money 28.6%')}</Tag>
      <Tag>{text('⏰ 定存 2027-02-14 到期', 'Deposit matures 2027-02-14')}</Tag>
    </View>
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Type weight="600" size={15}>{text('稳健理财', 'Stable picks')}</Type>
        <Type size={11} muted>{text('示例与公开资料 · 非推荐', 'Demo & public info · not advice')}</Type>
      </View>
      {featuredProducts.filter(item => item.cat === 'stable').map(productCard)}
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 6 }}>
        <Type weight="600" size={15}>{text('进阶理财', 'Growth picks')}</Type>
        <Type size={11} muted>{text('波动换空间 · R3+', 'Higher volatility · R3+')}</Type>
      </View>
      {featuredProducts.filter(item => item.cat === 'growth').map(productCard)}
    </View>
    {onOpenDataService ? <Action kind="secondary" label={text('按次购买金融数据服务', 'Pay-per-use data service')} onPress={onOpenDataService} /> : null}
    <Type size={12} muted>{text(DEMO_NOTE[0], DEMO_NOTE[1])}</Type>
  </>;
  const perf = () => <>
    <View style={{ padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.line, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Type weight="600">{text('我的组合 · 基金部分 · 净值K线', 'Portfolio funds · NAV candles')}</Type>
        <Type size={10} muted>{clock()}</Type>
      </View>
      <Type size={11} muted selectable>{text('标的：持仓中的基金部分（易方达 000009 · 华夏 003003 · 稳健短债示例 · 均衡混合示例，约 ¥105,990）· 模拟行情 · 每根约 1 分钟 · 虚线 = 当前净值', 'Underlying: the fund part of your holdings (E Fund 000009, ChinaAMC 003003 and demo entries, about ¥105,990). Simulated ticks, one candle ≈ 1 minute; dashed line = current NAV.')}</Type>
      <CandleChart key={`perf-${chartHorizon}`} candles={market.candles} price={price} count={HISTORY_COUNT} horizon={chartHorizon} chartKey={`perf-${chartHorizon}`} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 20 }}>
        <View><Type size={11} muted>{text('当前净值', 'Current NAV')}</Type><Type selectable weight="600">{price.toFixed(4)}</Type></View>
        <View><Type size={11} muted>{text('今日涨跌', "Today's change")}</Type><Type selectable weight="600" color={pct >= 0 ? colors.ink : colors.danger}>{pct >= 0 ? '+' : ''}{pct.toFixed(2)}%</Type></View>
        <View><Type size={11} muted>{text('今日收益（权益）', "Today's P&L")}</Type><Type selectable weight="600" color={pnl >= 0 ? colors.ink : colors.danger}>{pnl >= 0 ? '+' : ''}{money(pnl)}</Type></View>
      </View>
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 22 }}>
      <View><Type size={11} muted>{text('累计收益', 'Cumulative')}</Type><Type selectable weight="600">{money(HOLD_PNL + 3281.53)}</Type></View>
      <View><Type size={11} muted>{text('近 7 日', 'Last 7 days')}</Type><Type selectable weight="600">+¥312.40</Type></View>
      <View><Type size={11} muted>{text('近 30 日', 'Last 30 days')}</Type><Type selectable weight="600">+¥1,086.75</Type></View>
      <View><Type size={11} muted>{text('年化收益率', 'Annualized')}</Type><Type selectable weight="600">3.12%</Type></View>
      <View><Type size={11} muted>{text('波动率', 'Volatility')}</Type><Type selectable weight="600">2.1%</Type></View>
      <View><Type size={11} muted>{text('最大回撤', 'Max drawdown')}</Type><Type selectable weight="600" color={colors.danger}>-0.8%</Type></View>
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}><Tag accent>{RISK_LABEL.R2}</Tag><Tag>{text('组合整体风险', 'Portfolio risk')}</Tag></View>
    <Type size={12} muted>{text('历史收益与年化数据为模拟演示，不代表未来表现；年化收益率非承诺收益。风险等级参考产品分类（R1 最低 – R5 最高）。', 'Simulated history; annualized figures are not promised returns. Risk levels follow product classifications (R1 lowest – R5 highest).')}</Type>
  </>;
  const holdingsView = () => <>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
      <Type weight="600">{text(`持仓 ${holdings.length} 笔`, `${holdings.length} positions`)}</Type>
      <Type muted>{text(`市值 ${money(HOLD_MV)} · 成本 ${money(HOLD_COST)}`, `MV ${money(HOLD_MV)} · cost ${money(HOLD_COST)}`)}</Type>
    </View>
    {holdings.map((item: WealthHolding) => <View key={item.id} style={{ gap: 8, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Type weight="600">{item.name}</Type>
        <Tag accent={item.risk === 'R1' || item.risk === 'R2'}>{RISK_LABEL[item.risk]}</Tag>
      </View>
      <Type size={12} muted>{text(item.type[0], item.type[1])} · {item.code} · {text(`占比 ${(item.mv / HOLD_MV * 100).toFixed(1)}%`, `${(item.mv / HOLD_MV * 100).toFixed(1)}% of book`)} · {item.term}</Type>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 20 }}>
        <View><Type size={11} muted>{text('持有金额', 'Held')}</Type><Type selectable weight="500">{money(item.hold)}</Type></View>
        <View><Type size={11} muted>{text('当前市值', 'Market value')}</Type><Type selectable weight="500">{money(item.mv)}</Type></View>
        <View><Type size={11} muted>{text('收益', 'P&L')}</Type><Type selectable weight="500">{item.pnl > 0 ? '+' : ''}{money(item.pnl)}</Type></View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <Tag>{text(item.status[0], item.status[1])}</Tag>
        {item.official ? <Action kind="ghost" icon={ArrowUpRight} label={text('官方办理入口', 'Official channel')} onPress={() => gotoOutbound(item.name, item.official!)} /> : <Tag>{text('示例条目 · 官方渠道办理', 'Demo entry · invest via official channels')}</Tag>}
      </View>
    </View>)}
    <Type size={12} muted>{text('持仓为模拟账本演示。申购、赎回与存款支取在基金管理人直销、持牌销售机构或银行官方渠道完成；小Q不代办交易、不代收款。', 'Holdings are demo ledger entries. Transactions happen via fund managers, licensed distributors or banks; Q places no orders or payments.')}</Type>
  </>;
  const funds = () => <>
    <Type size={12} muted>{text('主流基金公开资料列举，排名不分先后、不构成推荐；风险等级为参考分类，收益特征以产品法律文件为准。', 'Public listings of mainstream funds, unordered and not recommendations. Risk levels are reference classifications; terms govern.')}</Type>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{fundCats.map(cat => <Choice key={cat.id} label={text(cat.title[0], cat.title[1])} selected={fundCat === cat.id} onPress={() => setFundCat(cat.id)} />)}</View>
    <Type size={12} muted>{text(`${filterFunds(marketFunds, fundCat).length} 只 · 公开资料`, `${filterFunds(marketFunds, fundCat).length} funds · public disclosures`)}</Type>
    {filterFunds(marketFunds, fundCat).map(fund => <View key={fund.code} style={{ gap: 7, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Type weight="600">{fund.name}</Type>
        <Tag accent={fund.risk === 'R1' || fund.risk === 'R2'}>{RISK_LABEL[fund.risk]}</Tag>
      </View>
      <Type size={12} muted selectable>{fund.code} · {text(fund.type[0], fund.type[1])} · {fund.org}</Type>
      <Type size={12}>{fund.feat}</Type>
      <Action kind="ghost" icon={ArrowUpRight} label={text('官方申购入口', 'Official subscription entry')} onPress={() => gotoOutbound(fund.org, `https://${fund.host}`)} />
    </View>)}
    <Type size={12} muted>{text('开户、申购与赎回在基金管理人官方直销渠道或持牌销售机构完成；小Q不代销基金、不代收款。基金投资有风险，历史业绩不代表未来表现。', 'Subscriptions happen via the manager or licensed distributors; Q does not distribute funds or collect payments. Funds involve risk; past performance does not predict future results.')}</Type>
    <View style={{ gap: 10, paddingTop: 8 }}>
      <Type size={15} weight="600">{text('公开基金目录 · 4 大类', 'Public fund catalogue · 4 categories')}</Type>
      <Type size={12} muted>{text('按官方公开页面整理的条目，可查看办理条件、费用说明与风险提示；不构成推荐。', 'Entries curated from official pages with eligibility, costs and risks; not recommendations.')}</Type>
      {financeCatalog.map(item => (
        <Pressable key={item.id} accessibilityRole="button" onPress={() => setCatalogItem(item)} style={({ pressed }) => ({ gap: 5, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.line, opacity: pressed ? 0.7 : 1 })}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Type weight="600" size={14}>{text(item.title[0], item.title[1])}</Type>
            <ArrowUpRight size={15} color={colors.muted} />
          </View>
          <Type size={12} muted>{text(item.company[0], item.company[1])} · {text(item.kind[0], item.kind[1])}</Type>
        </Pressable>
      ))}
      <Type size={12} muted>{text(`${financeCatalog.length} 条 · 资料整理于 2026-12-01`, `${financeCatalog.length} entries · reviewed 2026-12-01`)}</Type>
    </View>
  </>;
  const ai = () => <>
    <View style={{ gap: 10 }}>
      {aiLog.length ? aiLog.map(([question, answer], index) => <View key={index} style={{ gap: 6 }}>
        <View style={{ alignSelf: 'flex-end', backgroundColor: colors.accentBg, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12, maxWidth: '88%' }}><Type size={13}>{question}</Type></View>
        <View style={{ alignSelf: 'flex-start', backgroundColor: colors.soft, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12, maxWidth: '92%' }}><Type size={13} selectable>{answer}</Type></View>
      </View>) : <Type muted>{text('在下面输入问题，或点快捷问题；回答基于模拟账本与公开知识整理。', 'Type a question below or tap a shortcut; answers come from the demo ledger and public knowledge.')}</Type>}
    </View>
    <Input label={text('问小Q · 理财助手', 'Ask Q · wealth assistant')} placeholder={text('输入理财问题，如「我的组合稳吗」', 'Type a question, e.g. "is my portfolio stable?"')} value={aiInput} onChangeText={setAiInput} />
    <Action label={text('发送', 'Send')} disabled={!aiInput.trim()} onPress={() => { ask(aiInput); setAiInput(''); }} />
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {[[text('我的组合风险有多高？', 'How risky is my portfolio?'), text('当前组合以 R1–R2 资产为主（货币类约占一半），整体风险等级约 R2（中低）。近一年最大回撤 -0.8%，波动较低。', 'Dominated by R1–R2 assets; overall about R2 (low-medium), max drawdown -0.8% over the past year.')],
      [text('这个月收益怎么样？', 'How are returns this month?'), text(`近 30 日收益 +¥1,086.75；今日权益部分收益 ${pnl >= 0 ? '+' : ''}${money(pnl)}（实时模拟）。`, `Last 30 days +¥1,086.75; today ${pnl >= 0 ? '+' : ''}${money(pnl)} (simulated, live).`)],
      [text('哪笔快到期？', 'What matures soon?'), text('3 个月定存（演示）¥35,000 将于 2027-02-14 到期，其余持仓为活期或开放式，无近期到期安排。', 'The demo deposit (¥35,000) matures 2027-02-14; others are liquid or open-ended.')],
      [text('四笔钱怎么分？', 'How to split the four pockets?'), text('一般性框架：活钱管流动性（货币类）、稳健理财打底（短债/存款）、长期投资追求增长（均衡类）、保险保障兜底风险。当前分布见总览页四笔钱卡片；公开知识整理，不构成投资建议。', 'A common framework: liquidity, stable base, long-term growth, insurance protection. See the overview cards. Public knowledge only — not investment advice.')],
      [text('我的保障够吗？', 'Is my protection enough?'), text('保障是第四笔钱。先在「保障」页按方向核对目录（重疾/医疗/意外是常用自查起点），再前往承保公司官方渠道投保；小Q不代办投保，以下内容不构成投保建议。', 'Protection is the fourth pocket. Verify the catalogue on the Protection tab first, then apply on insurers\' official channels. Not insurance advice.')],
      [text('存款和基金怎么配更稳？', 'How to allocate more steadily?'), text('一般性信息：货币类流动性好、收益较低；债券类波动略高。稳健组合通常以货币与短债为基础。具体配置需结合你的目标与风险承受能力，不构成投资建议。', 'General information only. Not investment advice.')]].map(([question, answer], index) => <Choice key={index} label={question} selected={false} onPress={() => setAiLog(current => [...current, [question, answer] as [string, string]].slice(-8))} />)}
    </View>
    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <Choice label={text('什么是最大回撤？', 'What is max drawdown?')} selected={false} onPress={() => setAiLog(current => [...current, [text('什么是最大回撤？', 'What is max drawdown?'), text('最大回撤是区间内从最高点到其后最低点的最大跌幅，用于衡量下行风险。你的组合近一年最大回撤为 -0.8%（模拟数据）。', 'The largest peak-to-trough decline in a period. Your portfolio: -0.8% over the past year (simulated).')] as [string, string]].slice(-8))} />
      {onOpenChat ? <Action kind="secondary" label={text('在主对话中提问', 'Ask in main chat')} onPress={onOpenChat} /> : null}
    </View>
    <Type size={12} muted>{text('AI 回答为公开知识与模拟数据的信息整理，不构成投资建议；交易类操作不在对话中执行。', 'Answers summarize public knowledge and demo data; not investment advice. No trades execute in chat.')}</Type>
  </>;
  const shelf = () => <>
    <View style={{ gap: 12, padding: 20, borderRadius: 20, backgroundColor: colors.accentBg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Sparkles size={20} color={colors.accent} strokeWidth={1.6} /><Type size={13} muted>{text('我的资产（模拟）', 'My assets (demo)')}</Type></View>
        <Tag accent={switches.advisory}>{text(`自评 R2 · 中低`, 'Self R2')}</Tag>
      </View>
      <Type selectable size={30} weight="600" style={{ letterSpacing: -1 }}>{hideAssets ? '¥ ✽✽✽,✽✽✽.✽✽' : money(totalNow)}</Type>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 22 }}>
        <View><Type size={11} muted>{text('今日盈亏', "Today's P&L")}</Type><Type selectable weight="600" style={{ color: pnl >= 0 ? UP_RED : DOWN_GREEN }}>{hideAssets ? '✽✽✽' : `${pnl >= 0 ? '+' : ''}${money(pnl)}`}</Type></View>
        <View><Type size={11} muted>{text('累计收益', 'Cumulative')}</Type><Type selectable weight="600" style={{ color: UP_RED }}>{hideAssets ? '✽✽✽' : `+${money(HOLD_PNL + 3281.53)}`}</Type></View>
        <View><Type size={11} muted>{text('持仓', 'Positions')}</Type><Type weight="600">{holdings.length} {text('笔', '')}</Type></View>
      </View>
      <View style={{ gap: 5 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Type size={11} muted>{text('🎯 旅行基金', '🎯 Travel fund')}</Type>
          <Type size={11} muted selectable>{Math.round(savingsGoal.progress * 100)}% · {text('每月 ¥2,000（演示）', '¥2,000 monthly (demo)')}</Type>
        </View>
        <View style={{ height: 7, borderRadius: 4, backgroundColor: colors.soft, overflow: 'hidden' }}>
          <View style={{ width: `${Math.round(savingsGoal.progress * 100)}%`, height: '100%', backgroundColor: colors.accent }} />
        </View>
      </View>
    </View>
    <View style={{ gap: 8, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.line }}>
      <Type weight="600" size={14}>{text('适当性与风险', 'Suitability & risk')}<Type size={10} muted>  {text('正式测评由持牌机构完成', 'formal assessment at licensed firms')}</Type></Type>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <Tag accent>{text('自评 R2 · 中低', 'Self R2')}</Tag>
        <Action kind="ghost" label={text('重新评估（演示）', 'Re-assess (demo)')} onPress={() => setRiskSheet(true)} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <Type size={12}>{text('高风险产品可见性', 'High-risk visibility')}</Type>
        <Choice label={switches.advisory ? text('R4–R5 可见', 'Visible') : text('已隐藏', 'Hidden')} selected={false} onPress={() => setSwitches(current => ({ ...current, advisory: !current.advisory }))} />
      </View>
    </View>
    <View style={{ gap: 8, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.line }}>
      <Type weight="600" size={14}>{text('数据授权', 'Data authorization')}</Type>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <Type size={12}>{text('公开行情', 'Public quotes')}</Type>
        <Choice label={switches.market ? text('已授权', 'Granted') : text('已关闭', 'Off')} selected={false} onPress={() => setSwitches(current => ({ ...current, market: !current.market }))} />
        <Type size={12}>{text('用量统计', 'Usage stats')}</Type>
        <Choice label={switches.usage ? text('已授权', 'Granted') : text('已关闭', 'Off')} selected={false} onPress={() => setSwitches(current => ({ ...current, usage: !current.usage }))} />
      </View>
    </View>
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Type weight="600" size={15}>{text('我的常用', 'My frequent picks')}</Type>
        <Type size={11} muted>{text('示例类别 · 非推荐', 'Demo categories · not advice')}</Type>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{shelfRisks.map(item => <Choice key={item.id} label={text(item.title[0], item.title[1])} selected={shelfRisk === item.id} onPress={() => setShelfRisk(item.id)} />)}</View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{shelfTerms.map(item => <Choice key={item.id} label={text(item.title[0], item.title[1])} selected={shelfTerm === item.id} onPress={() => setShelfTerm(item.id)} />)}</View>
      <Type size={12} muted>{text(`${filterShelf(shelfItems, shelfRisk, shelfTerm).length} 项匹配`, `${filterShelf(shelfItems, shelfRisk, shelfTerm).length} items`)}</Type>
      {filterShelf(shelfItems, shelfRisk, shelfTerm).map((item: ShelfItem) => <View key={item.name} style={{ gap: 6, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Type weight="600">{item.name}</Type>
          <Tag accent={item.risk === 'R1' || item.risk === 'R2'}>{RISK_LABEL[item.risk]}</Tag>
        </View>
        <Type size={12} muted selectable>{item.bench}</Type>
        <Type size={12} muted>{text(`起投 ${item.min} · ${item.term}`, `From ${item.min} · ${item.term}`)}</Type>
      </View>)}
    </View>
    <Type size={12} muted>{text('我的常用为公开产品类别的示例展示，不构成推荐或个性化排序；实际投资在持牌销售机构办理，R4/R5 需先完成正式风险测评。', 'Frequent picks are demo categories. Invest via licensed distributors; R4/R5 require a formal risk assessment first.')}</Type>
  </>;
  const settings = () => <>
    <Row title={text('银行卡', 'Bank cards')} subtitle={text('模拟银行卡 ×3；演示资金与理财模拟账本分开管理。港币钱包（真实）充值通道未接通，与模拟账本隔离。适当性自评、高风险可见性与数据授权已移至「我的」页。', '3 demo cards; demo funds stay separate from the wealth ledger. The real HKD wallet top-up is not connected. Suitability, visibility and data authorization moved to the Mine tab.')} last />
    <Type size={12} muted>{text('本页均为演示状态标注。真实数据授权与适当性评估以持牌机构流程为准。', 'All states here are demo annotations; real authorizations follow licensed processes.')}</Type>
  </>;
  const protection = () => <>
    <Type size={12} muted>{text('第四笔钱 · 保障规划视图：以下为保险目录镜像（43 类入口，双口径）。投保前逐条核对，投保申请在承保公司官方渠道完成；小Q不代办投保、不报价、不收款。', 'The fourth pocket: a planning mirror of the insurance catalogue (43 entries, dual taxonomy). Verify before applying — applications happen on insurers\' official channels. Q places no applications, quotes or payments.')}</Type>
    {insuranceGroups.map(group => <View key={group.id} style={{ gap: 6 }}>
      <Type weight="600" size={14}>{text(group.title[0], group.title[1])} · {insuranceTypes.filter(item => item.group === group.id).length}</Type>
      {insuranceTypes.filter(item => item.group === group.id).map(item => {
        const expanded = expandedInsurance === item.id;
        return <View key={item.id} style={{ borderRadius: 12, borderWidth: 1, borderColor: colors.line }}>
          <Row title={text(item.title[0], item.title[1])} subtitle={text(item.coverage[0], item.coverage[1])} last onPress={() => setExpandedInsurance(expanded ? null : item.id)} />
          {expanded ? <View style={{ gap: 6, padding: 12, paddingTop: 0 }}>
            <Type size={12} muted selectable>{text('监管归属', 'Regulation')}：{text(regClasses[item.regClass][0], regClasses[item.regClass][1])} · {text(regSubLabels[item.regSub][0], regSubLabels[item.regSub][1])} · {text(formTags[item.formTag][0], formTags[item.formTag][1])}</Type>
            <Type size={12} muted selectable>{text('重点核对', 'Check carefully')}：{item.caution}</Type>
            <Type size={12} muted>{text('承保公司官方投保入口（列举 3 家，非排名非推荐）：', 'Official insurer entries (3 listed, not a ranking or recommendation):')}</Type>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(groupInsurers[group.id] ?? []).map(insurer => <Choice key={insurer.url} label={`${text(insurer.name[0], insurer.name[1])} ↗`} selected={false} onPress={() => gotoOutbound(text(insurer.name[0], insurer.name[1]), insurer.url)} />)}
            </View>
            <Type size={11} muted>{text(`条目整理于 ${item.updatedAt} · 保障豁免、等待期、理赔材料以条款为准；详见「保险」页。`, `Reviewed ${item.updatedAt}. Exclusions, waiting periods and claim documents follow policy terms; see the Insurance page for details.`)}</Type>
          </View> : null}
        </View>;
      })}
    </View>)}
    <Type size={12} muted>{text('本视图与「保险」页为同一目录的两面：理财侧看配置，保险侧看核对。任何修改不得让用户产生「可以在这里买保险」的预期。', 'This view and the Insurance page share one catalogue: allocation here, verification there. Users must never expect to buy insurance inside Q.')}</Type>
  </>;
  const views = { overview, perf, holdings: holdingsView, funds, protection, ai, shelf, settings };
  return <Page
    title={text('理财', 'Wealth')}
    action={<Action kind="ghost" label={text('模拟账本', 'Demo ledger')} onPress={() => setRiskSheet(true)} />}
    description={text('模拟持仓、公开基金资料与按次数据服务在一个页面。不构成投资建议。', 'A demo portfolio, public fund directory and pay-per-use data on one screen. Not investment advice.')}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {tabs.map(tab => <Choice key={tab.id} label={text(tab.title[0], tab.title[1])} selected={page === tab.id && !detail} onPress={() => { setDetail(null); setPage(tab.id); }} />)}
    </View>
    {detail ? detailView() : views[page]()}
    <Sheet visible={!!catalogItem} title={catalogItem ? text(catalogItem.title[0], catalogItem.title[1]) : ''} onClose={() => setCatalogItem(null)}>
      {catalogItem ? <>
        <Type size={13} muted>{text(catalogItem.company[0], catalogItem.company[1])} · {text(catalogItem.kind[0], catalogItem.kind[1])}</Type>
        <Type>{text(catalogItem.summary[0], catalogItem.summary[1])}</Type>
        <Type size={13} weight="600">{text('办理条件', 'Eligibility')}</Type>
        <Type size={13} muted>{text(catalogItem.eligibility[0], catalogItem.eligibility[1])}</Type>
        <Type size={13} weight="600">{text('费用与价格', 'Costs and pricing')}</Type>
        <Type size={13} muted>{text(catalogItem.costs[0], catalogItem.costs[1])}</Type>
        <Type size={13} weight="600">{text('风险提示', 'Risks')}</Type>
        <Type size={13} muted>{text(catalogItem.risk[0], catalogItem.risk[1])}</Type>
        <Type size={13} weight="600">{text('办理前准备', 'Before you apply')}</Type>
        {catalogItem.preparation.map((step, index) => <Type key={index} size={13} muted>· {text(step[0], step[1])}</Type>)}
        <Action icon={ArrowUpRight} label={text('前往官方页面', 'Open official page')}
          onPress={() => gotoOutbound(text(catalogItem.title[0], catalogItem.title[1]), catalogItem.url)} />
      </> : null}
    </Sheet>
    <Sheet visible={!!outbound} title={text('前往官方网站', 'Visit official website')} onClose={() => setOutbound(null)}>
      {outbound ? <>
        <Type>{text('即将离开小Q，打开以下官方页面：', 'You are leaving Q for this official page:')}</Type>
        <Type weight="600">{outbound.title}</Type>
        <Type selectable size={13}>{outbound.url}</Type>
        <Type muted>{text('开户、申购、赎回、投保与费率确认均在官方渠道完成；小Q不代办交易、不代收款，也不会自动提交任何资料。', 'Account opening, orders, policies and fee confirmation happen on the official channel. Q places no orders or payments and submits nothing automatically.')}</Type>
        {linkError ? <Type color={colors.danger}>{text('未能打开，请重试或复制上方链接。', 'Unable to open. Retry or copy the link above.')}</Type> : null}
        <Action icon={ArrowUpRight} label={text('继续打开', 'Continue')} onPress={() => void openOutbound()} />
        <Action kind="secondary" label={text('返回', 'Back')} onPress={() => setOutbound(null)} />
      </> : null}
    </Sheet>
    <Sheet visible={riskSheet} title={text('模拟账本说明', 'About the demo ledger')} onClose={() => setRiskSheet(false)}>
      <Type>{text(DEMO_NOTE[0], DEMO_NOTE[1])}</Type>
      <Type>{text(DISCLAIMER[0], DISCLAIMER[1])}</Type>
      <Action label={text('知道了', 'Got it')} onPress={() => setRiskSheet(false)} />
    </Sheet>
  </Page>;
}
