import { useMemo, useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Defs, G, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { ChevronLeft, ChevronRight, Crosshair } from 'lucide-react-native';
import { Type, useDesign } from '../design';
import {
  formatAmountOrUnclear,
  formatNumOrUnclear,
  formatPctOrUnclear,
  formatVolumeHandsOrUnclear,
  unclearLabel,
  type FundNavPoint,
  type KlineCandle,
  type KlineSeries,
} from './cleanse';

const CHART_HEIGHT = 236;
const VOL_HEIGHT = 56;
const TOP_PAD = 14;
const BOTTOM_PAD = 18;
const LEFT_PAD = 8;
const RIGHT_AXIS_WIDTH = 64;

function financeColors(theme: 'warm' | 'light' | 'dark') {
  if (theme === 'dark') {
    return {
      up: '#F06466',
      down: '#34C78E',
      ma5: '#F4B942',
      ma10: '#5BC4E6',
      ma20: '#B589F6',
      grid: '#26333D',
      cross: '#9CB2C0',
      areaTop: '#5BC4E6',
    };
  }
  return {
    up: '#D9383A',
    down: '#129968',
    ma5: '#D98218',
    ma10: '#08789B',
    ma20: '#7C4DFF',
    grid: '#E6ECEF',
    cross: '#536875',
    areaTop: '#08789B',
  };
}

function buildPolylinePath(points: { x: number; y: number }[]): string {
  if (!points.length) return '';
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

function shortTimeLabel(time: string, intraday: boolean): string {
  if (intraday) return time.slice(11, 16) || time;
  return time.length >= 16 ? time.slice(5, 16) : time.slice(5, 10);
}

export function StockKlineChart({
  series,
  visibleCount,
  showMa5,
  showMa10,
  showMa20,
}: {
  series: KlineSeries;
  visibleCount: number;
  showMa5: boolean;
  showMa10: boolean;
  showMa20: boolean;
}) {
  const { colors, theme, text, locale } = useDesign();
  const fc = financeColors(theme);
  const [containerWidth, setContainerWidth] = useState(340);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const isIntraday = series.period === '1m';
  const candles = useMemo<KlineCandle[]>(() => {
    if (isIntraday) return series.candles;
    return series.candles.slice(-visibleCount);
  }, [isIntraday, series.candles, visibleCount]);

  const activeIdx = selectedIndex !== null && selectedIndex < candles.length ? selectedIndex : candles.length - 1;
  const activeCandle = candles[activeIdx] ?? null;

  const plotWidth = Math.max(160, containerWidth - LEFT_PAD - RIGHT_AXIS_WIDTH);
  const pricePlotHeight = CHART_HEIGHT - TOP_PAD - BOTTOM_PAD;
  const totalHeight = CHART_HEIGHT + VOL_HEIGHT + 24;

  const stats = useMemo(() => {
    if (!candles.length) return null;
    let maxP = -Infinity;
    let minP = Infinity;
    let maxVol = 0;
    for (const c of candles) {
      if (c.high > maxP) maxP = c.high;
      if (c.low < minP) minP = c.low;
      if (showMa5 && c.ma5 !== null) { maxP = Math.max(maxP, c.ma5); minP = Math.min(minP, c.ma5); }
      if (showMa10 && c.ma10 !== null) { maxP = Math.max(maxP, c.ma10); minP = Math.min(minP, c.ma10); }
      if (showMa20 && c.ma20 !== null) { maxP = Math.max(maxP, c.ma20); minP = Math.min(minP, c.ma20); }
      if (isIntraday && c.avgPrice !== null) { maxP = Math.max(maxP, c.avgPrice); minP = Math.min(minP, c.avgPrice); }
      if (c.volume !== null && c.volume > maxVol) maxVol = c.volume;
    }
    if (isIntraday && series.preClose !== null) {
      maxP = Math.max(maxP, series.preClose);
      minP = Math.min(minP, series.preClose);
    }
    const pad = Math.max((maxP - minP) * 0.08, maxP * 0.002, 0.01);
    return { maxP: maxP + pad, minP: Math.max(0, minP - pad), maxVol: Math.max(maxVol, 1) };
  }, [candles, isIntraday, series.preClose, showMa5, showMa10, showMa20]);

  const onLayout = (event: LayoutChangeEvent) => {
    const w = Math.floor(event.nativeEvent.layout.width);
    if (w > 120 && Math.abs(w - containerWidth) > 2) setContainerWidth(w);
  };

  if (!candles.length || !stats) {
    return (
      <View style={{ padding: 24, borderRadius: 16, backgroundColor: colors.soft, alignItems: 'center', gap: 6 }}>
        <Type size={14} weight="500">{text('暂无有效 K 线数据', 'No valid K-line data')}</Type>
        <Type size={12} muted>{text('该周期返回的数据为空或均已被清洗剔除。', 'No valid records remained after cleansing.')}</Type>
      </View>
    );
  }

  const step = plotWidth / Math.max(candles.length, 1);
  const candleWidth = Math.max(2, Math.min(11, step * 0.68));
  const yOf = (price: number) => TOP_PAD + ((stats.maxP - price) / Math.max(stats.maxP - stats.minP, 1e-6)) * pricePlotHeight;
  const xOf = (index: number) => LEFT_PAD + step * (index + 0.5);

  const gridPrices = [0, 0.25, 0.5, 0.75, 1].map(ratio => stats.maxP - (stats.maxP - stats.minP) * ratio);
  const latest = candles[candles.length - 1];
  const latestY = yOf(latest.close);
  const latestUp = (latest.changePct ?? (latest.close - latest.open)) >= 0;

  const maPath = (key: 'ma5' | 'ma10' | 'ma20') => {
    const pts: { x: number; y: number }[] = [];
    candles.forEach((c, i) => {
      const v = c[key];
      if (v !== null) pts.push({ x: xOf(i), y: yOf(v) });
    });
    return buildPolylinePath(pts);
  };

  const intradayLine = isIntraday ? buildPolylinePath(candles.map((c, i) => ({ x: xOf(i), y: yOf(c.close) }))) : '';
  const intradayArea = isIntraday && candles.length > 1
    ? `${intradayLine} L${xOf(candles.length - 1).toFixed(1)},${(CHART_HEIGHT - BOTTOM_PAD).toFixed(1)} L${xOf(0).toFixed(1)},${(CHART_HEIGHT - BOTTOM_PAD).toFixed(1)} Z`
    : '';
  const intradayAvgLine = isIntraday
    ? buildPolylinePath(candles.flatMap((c, i) => c.avgPrice !== null ? [{ x: xOf(i), y: yOf(c.avgPrice) }] : []))
    : '';

  const handleSelectX = (locationX: number) => {
    const relative = locationX - LEFT_PAD;
    if (relative < 0 || relative > plotWidth) return;
    const idx = Math.max(0, Math.min(candles.length - 1, Math.floor(relative / step)));
    setSelectedIndex(idx);
  };

  const u = unclearLabel(locale);
  const activeUp = activeCandle ? (activeCandle.changePct !== null ? activeCandle.changePct >= 0 : activeCandle.close >= activeCandle.open) : true;
  const xTicks = [0, Math.floor((candles.length - 1) / 2), candles.length - 1].filter((v, i, arr) => arr.indexOf(v) === i);

  return (
    <View style={{ gap: 10 }}>
      {/* Top OHLC & Crosshair Inspector Bar */}
      {activeCandle ? (
        <View style={{ backgroundColor: colors.soft, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Crosshair size={13} color={colors.accent} />
              <Type size={12} mono weight="600">{activeCandle.time}</Type>
              <Type size={12} mono weight="600" color={activeUp ? fc.up : fc.down}>
                {formatPctOrUnclear(activeCandle.changePct, locale)}
              </Type>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={text('上一根K线', 'Previous candle')}
                onPress={() => setSelectedIndex(Math.max(0, activeIdx - 1))}
                style={({ pressed }) => ({ width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.accentBg : colors.surface })}
              >
                <ChevronLeft size={16} color={colors.ink} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={text('下一根K线', 'Next candle')}
                onPress={() => setSelectedIndex(Math.min(candles.length - 1, activeIdx + 1))}
                style={({ pressed }) => ({ width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.accentBg : colors.surface })}
              >
                <ChevronRight size={16} color={colors.ink} />
              </Pressable>
              {selectedIndex !== null ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={text('回到最新', 'Jump to latest')}
                  onPress={() => setSelectedIndex(null)}
                  style={({ pressed }) => ({ paddingHorizontal: 8, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.accentBg : colors.surface })}
                >
                  <Type size={11} color={colors.accent} weight="500">{text('最新', 'Latest')}</Type>
                </Pressable>
              ) : null}
            </View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <Type size={12} mono muted>{text('开', 'O')} <Type size={12} mono weight="500">{formatNumOrUnclear(activeCandle.open, locale, series.decimals)}</Type></Type>
            <Type size={12} mono muted>{text('高', 'H')} <Type size={12} mono weight="500" color={fc.up}>{formatNumOrUnclear(activeCandle.high, locale, series.decimals)}</Type></Type>
            <Type size={12} mono muted>{text('低', 'L')} <Type size={12} mono weight="500" color={fc.down}>{formatNumOrUnclear(activeCandle.low, locale, series.decimals)}</Type></Type>
            <Type size={12} mono muted>{text('收', 'C')} <Type size={12} mono weight="600">{formatNumOrUnclear(activeCandle.close, locale, series.decimals)}</Type></Type>
            <Type size={12} mono muted>{text('量', 'V')} <Type size={12} mono>{formatVolumeHandsOrUnclear(activeCandle.volume, locale)}</Type></Type>
            <Type size={12} mono muted>{text('额', 'Amt')} <Type size={12} mono>{formatAmountOrUnclear(activeCandle.amount, locale)}</Type></Type>
          </View>
          {!isIntraday ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              {showMa5 ? <Type size={11} mono color={fc.ma5}>MA5 {formatNumOrUnclear(activeCandle.ma5, locale, series.decimals)}</Type> : null}
              {showMa10 ? <Type size={11} mono color={fc.ma10}>MA10 {formatNumOrUnclear(activeCandle.ma10, locale, series.decimals)}</Type> : null}
              {showMa20 ? <Type size={11} mono color={fc.ma20}>MA20 {formatNumOrUnclear(activeCandle.ma20, locale, series.decimals)}</Type> : null}
              <Type size={11} muted>{text('红涨绿跌 · 点击图表定位单根K线', 'Red up / Green down · Tap chart to inspect')}</Type>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              <Type size={11} mono color={fc.ma10}>{text('分时价', 'Price')} {formatNumOrUnclear(activeCandle.close, locale, series.decimals)}</Type>
              <Type size={11} mono color={fc.ma5}>{text('均价', 'Avg')} {formatNumOrUnclear(activeCandle.avgPrice, locale, series.decimals)}</Type>
              <Type size={11} mono muted>{text('昨收', 'Prev')} {series.preClose !== null ? series.preClose.toFixed(series.decimals) : u}</Type>
            </View>
          )}
        </View>
      ) : null}

      {/* Interactive SVG Canvas */}
      <View
        onLayout={onLayout}
        style={{ backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.line, overflow: 'hidden', paddingVertical: 4 }}
      >
        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel={text('K线与成交量走势图，点击选择任意时间点查看详细价格', 'K-line and volume chart, tap to inspect any point')}
          onPress={event => handleSelectX(event.nativeEvent.locationX)}
        >
          <Svg width={containerWidth} height={totalHeight}>
            <Defs>
              <LinearGradient id="intradayFill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={fc.areaTop} stopOpacity={0.22} />
                <Stop offset="100%" stopColor={fc.areaTop} stopOpacity={0.01} />
              </LinearGradient>
            </Defs>

            {/* Horizontal grid & right Y-axis labels */}
            {gridPrices.map((price, idx) => {
              const y = yOf(price);
              return (
                <G key={idx}>
                  <Line x1={LEFT_PAD} y1={y} x2={LEFT_PAD + plotWidth} y2={y} stroke={fc.grid} strokeWidth={1} strokeDasharray={idx === 0 || idx === 4 ? undefined : '3,3'} />
                  <SvgText x={LEFT_PAD + plotWidth + 6} y={y + 4} fontSize={10} fill={colors.muted}>
                    {price.toFixed(series.decimals)}
                  </SvgText>
                </G>
              );
            })}

            {/* Intraday preClose baseline */}
            {isIntraday && series.preClose !== null ? (
              <Line
                x1={LEFT_PAD}
                y1={yOf(series.preClose)}
                x2={LEFT_PAD + plotWidth}
                y2={yOf(series.preClose)}
                stroke={colors.muted}
                strokeWidth={1}
                strokeDasharray="4,4"
              />
            ) : null}

            {/* Intraday area/line OR Candlestick bars */}
            {isIntraday ? (
              <>
                {intradayArea ? <Path d={intradayArea} fill="url(#intradayFill)" /> : null}
                {intradayLine ? <Path d={intradayLine} fill="none" stroke={fc.ma10} strokeWidth={1.8} /> : null}
                {intradayAvgLine ? <Path d={intradayAvgLine} fill="none" stroke={fc.ma5} strokeWidth={1.3} strokeDasharray="3,2" /> : null}
              </>
            ) : (
              <>
                {candles.map((c, i) => {
                  const cx = xOf(i);
                  const up = c.close >= c.open;
                  const stroke = up ? fc.up : fc.down;
                  const topY = yOf(Math.max(c.open, c.close));
                  const botY = yOf(Math.min(c.open, c.close));
                  const bodyH = Math.max(1.5, botY - topY);
                  return (
                    <G key={c.time}>
                      <Line x1={cx} y1={yOf(c.high)} x2={cx} y2={yOf(c.low)} stroke={stroke} strokeWidth={1.1} />
                      <Rect
                        x={cx - candleWidth / 2}
                        y={topY}
                        width={candleWidth}
                        height={bodyH}
                        fill={stroke}
                        rx={0.6}
                      />
                    </G>
                  );
                })}
                {showMa5 ? <Path d={maPath('ma5')} fill="none" stroke={fc.ma5} strokeWidth={1.2} /> : null}
                {showMa10 ? <Path d={maPath('ma10')} fill="none" stroke={fc.ma10} strokeWidth={1.2} /> : null}
                {showMa20 ? <Path d={maPath('ma20')} fill="none" stroke={fc.ma20} strokeWidth={1.2} /> : null}
              </>
            )}

            {/* Latest price dashed line & pill */}
            <Line x1={LEFT_PAD} y1={latestY} x2={LEFT_PAD + plotWidth} y2={latestY} stroke={latestUp ? fc.up : fc.down} strokeWidth={0.9} strokeDasharray="3,3" />
            <Rect x={LEFT_PAD + plotWidth + 2} y={latestY - 9} width={RIGHT_AXIS_WIDTH - 4} height={18} rx={4} fill={latestUp ? fc.up : fc.down} />
            <SvgText x={LEFT_PAD + plotWidth + 6} y={latestY + 4} fontSize={10} fontWeight="600" fill="#FFFFFF">
              {latest.close.toFixed(series.decimals)}
            </SvgText>

            {/* Crosshair for selected candle */}
            {activeCandle ? (
              <>
                <Line x1={xOf(activeIdx)} y1={TOP_PAD} x2={xOf(activeIdx)} y2={CHART_HEIGHT + VOL_HEIGHT} stroke={fc.cross} strokeWidth={0.9} strokeDasharray="2,2" />
                <Line x1={LEFT_PAD} y1={yOf(activeCandle.close)} x2={LEFT_PAD + plotWidth} y2={yOf(activeCandle.close)} stroke={fc.cross} strokeWidth={0.8} strokeDasharray="2,2" />
              </>
            ) : null}

            {/* Volume sub-chart */}
            <Line x1={LEFT_PAD} y1={CHART_HEIGHT} x2={LEFT_PAD + plotWidth} y2={CHART_HEIGHT} stroke={fc.grid} strokeWidth={1} />
            <SvgText x={LEFT_PAD + plotWidth + 6} y={CHART_HEIGHT + 12} fontSize={9} fill={colors.muted}>
              {text('成交量', 'Vol')}
            </SvgText>
            <SvgText x={LEFT_PAD + plotWidth + 6} y={CHART_HEIGHT + 24} fontSize={9} fill={colors.muted}>
              {formatVolumeHandsOrUnclear(stats.maxVol, locale)}
            </SvgText>
            {candles.map((c, i) => {
              const v = c.volume ?? 0;
              const h = Math.max(1, (v / stats.maxVol) * (VOL_HEIGHT - 6));
              const up = c.close >= c.open;
              return (
                <Rect
                  key={`v-${c.time}`}
                  x={xOf(i) - Math.max(1, candleWidth / 2)}
                  y={CHART_HEIGHT + VOL_HEIGHT - h}
                  width={Math.max(1.5, candleWidth)}
                  height={h}
                  fill={up ? fc.up : fc.down}
                  opacity={i === activeIdx ? 0.95 : 0.55}
                />
              );
            })}

            {/* X-axis timestamps */}
            {xTicks.map((idx, pos) => (
              <SvgText
                key={idx}
                x={pos === 0 ? LEFT_PAD + 2 : pos === xTicks.length - 1 ? LEFT_PAD + plotWidth - 4 : xOf(idx)}
                y={CHART_HEIGHT + VOL_HEIGHT + 16}
                fontSize={10}
                fill={colors.muted}
                textAnchor={pos === 0 ? 'start' : pos === xTicks.length - 1 ? 'end' : 'middle'}
              >
                {shortTimeLabel(candles[idx].time, isIntraday)}
              </SvgText>
            ))}
          </Svg>
        </Pressable>
      </View>
    </View>
  );
}

export function FundNavChart({ history }: { history: FundNavPoint[] }) {
  const { colors, theme, text, locale } = useDesign();
  const fc = financeColors(theme);
  const [width, setWidth] = useState(340);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const points = useMemo(() => history.slice(-60), [history]);
  const activeIdx = selectedIdx !== null && selectedIdx < points.length ? selectedIdx : points.length - 1;
  const active = points[activeIdx] ?? null;

  const stats = useMemo(() => {
    if (!points.length) return null;
    const vals = points.map(p => p.unitNav);
    const max = Math.max(...vals);
    const min = Math.min(...vals);
    const pad = Math.max((max - min) * 0.12, 0.005);
    return { max: max + pad, min: Math.max(0, min - pad) };
  }, [points]);

  if (!points.length || !stats) {
    return (
      <View style={{ padding: 20, borderRadius: 14, backgroundColor: colors.soft }}>
        <Type size={13} muted>{text('暂无历史净值曲线数据（或缺失）。', 'No historical NAV points available.')}</Type>
      </View>
    );
  }

  const h = 168;
  const plotW = Math.max(140, width - LEFT_PAD - RIGHT_AXIS_WIDTH);
  const plotH = h - 34;
  const step = plotW / Math.max(points.length - 1, 1);
  const xOf = (i: number) => LEFT_PAD + i * step;
  const yOf = (v: number) => 12 + ((stats.max - v) / Math.max(stats.max - stats.min, 1e-6)) * plotH;
  const line = buildPolylinePath(points.map((p, i) => ({ x: xOf(i), y: yOf(p.unitNav) })));
  const area = points.length > 1
    ? `${line} L${xOf(points.length - 1).toFixed(1)},${(12 + plotH).toFixed(1)} L${xOf(0).toFixed(1)},${(12 + plotH).toFixed(1)} Z`
    : '';
  const gridVals = [stats.max, (stats.max + stats.min) / 2, stats.min];

  return (
    <View style={{ gap: 8 }}>
      {active ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, backgroundColor: colors.soft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 }}>
          <Type size={12} mono weight="600">{active.date}</Type>
          <Type size={12} mono>{text('单位净值', 'NAV')} {active.unitNav.toFixed(4)}</Type>
          <Type size={12} mono muted>{text('累计', 'Acc')} {formatNumOrUnclear(active.accNav, locale, 4)}</Type>
          <Type size={12} mono weight="600" color={(active.dailyChangePct ?? 0) >= 0 ? fc.up : fc.down}>
            {formatPctOrUnclear(active.dailyChangePct, locale)}
          </Type>
        </View>
      ) : null}
      <View
        onLayout={e => { const w = Math.floor(e.nativeEvent.layout.width); if (w > 120) setWidth(w); }}
        style={{ backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}
      >
        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel={text('基金历史净值走势图', 'Fund historical NAV chart')}
          onPress={e => {
            const rel = e.nativeEvent.locationX - LEFT_PAD;
            if (rel < 0 || rel > plotW) return;
            setSelectedIdx(Math.max(0, Math.min(points.length - 1, Math.round(rel / step))));
          }}
        >
          <Svg width={width} height={h}>
            <Defs>
              <LinearGradient id="navFill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={colors.accent} stopOpacity={0.22} />
                <Stop offset="100%" stopColor={colors.accent} stopOpacity={0.01} />
              </LinearGradient>
            </Defs>
            {gridVals.map((v, idx) => (
              <G key={idx}>
                <Line x1={LEFT_PAD} y1={yOf(v)} x2={LEFT_PAD + plotW} y2={yOf(v)} stroke={fc.grid} strokeWidth={1} strokeDasharray={idx === 1 ? '3,3' : undefined} />
                <SvgText x={LEFT_PAD + plotW + 6} y={yOf(v) + 4} fontSize={10} fill={colors.muted}>{v.toFixed(4)}</SvgText>
              </G>
            ))}
            {area ? <Path d={area} fill="url(#navFill)" /> : null}
            {line ? <Path d={line} fill="none" stroke={colors.accent} strokeWidth={2} /> : null}
            {active ? <Line x1={xOf(activeIdx)} y1={12} x2={xOf(activeIdx)} y2={12 + plotH} stroke={fc.cross} strokeWidth={1} strokeDasharray="2,2" /> : null}
            <SvgText x={LEFT_PAD + 2} y={h - 6} fontSize={10} fill={colors.muted}>{points[0].date}</SvgText>
            <SvgText x={LEFT_PAD + plotW - 2} y={h - 6} fontSize={10} fill={colors.muted} textAnchor="end">{points[points.length - 1].date}</SvgText>
          </Svg>
        </Pressable>
      </View>
    </View>
  );
}
