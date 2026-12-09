import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFlashAnalysisDraft,
  buildFundAnalysisDraft,
  buildStockAnalysisDraft,
  formatAmountOrUnclear,
  formatNumOrUnclear,
  formatPctOrUnclear,
  mergeAndDeduplicateFlashes,
  normalizeMinuteTimestamp,
  parseClsTelegraphHtml,
  parseEastmoneyIndices,
  parseEastmoneyKlines,
  parseEastmoneyQuote,
  parseEastmoneySseNotices,
  parseSzseNotices,
  parseTiantianFundDetail,
  UNCLEAR_EN,
  UNCLEAR_ZH,
} from './cleanse.ts';

const NOW_MS = Date.UTC(2026, 10, 30, 14, 30, 0); // 2026-11-30 22:30 UTC+8

test('minute timestamp normalization handles epoch, strings, rejects invalid and future anomalies', () => {
  assert.equal(normalizeMinuteTimestamp('2026-11-30 14:55:23', NOW_MS)?.formatted, '2026-11-30 14:55');
  assert.equal(normalizeMinuteTimestamp('2026-11-30 14:55', NOW_MS)?.minutePrecision, true);
  assert.equal(normalizeMinuteTimestamp('2026-11-30', NOW_MS)?.minutePrecision, false);
  const unixSec = Math.floor(Date.UTC(2026, 10, 30, 7, 0, 0) / 1000); // 15:00 CST
  assert.equal(normalizeMinuteTimestamp(unixSec, NOW_MS)?.formatted, '2026-11-30 15:00');
  assert.equal(normalizeMinuteTimestamp('2026-02-30 10:00', NOW_MS), null);
  assert.equal(normalizeMinuteTimestamp('2035-01-01 09:30', NOW_MS), null);
  assert.equal(normalizeMinuteTimestamp('--', NOW_MS), null);
});

test('Eastmoney indices cleanse drops anomalies, invalid rows, duplicates and records unclear fields', () => {
  const res = parseEastmoneyIndices({
    data: {
      diff: [
        { f12: '000001', f13: 1, f14: '上证指数', f2: 3674.49, f3: 1.89, f4: 68.0, f124: Math.floor(Date.UTC(2026, 10, 30, 7, 0, 0) / 1000) },
        { f12: '000001', f13: 1, f14: '上证指数', f2: 3674.49, f3: 1.89, f4: 68.0, f124: Math.floor(Date.UTC(2026, 10, 30, 7, 0, 0) / 1000) }, // duplicate
        { f12: '399001', f13: 0, f14: '深证成指', f2: -10, f3: 1.0, f4: 10 }, // anomaly negative price
        { f12: 'BAD', f13: 1, f14: '坏代码', f2: 100, f3: 0, f4: 0 }, // invalid code
        { f12: '399006', f13: 0, f14: '创业板指', f2: 2542.18, f3: '-', f4: '-', f124: null }, // missing changePct & time
      ],
    },
  }, NOW_MS);
  assert.equal(res.items.length, 2);
  assert.equal(res.report.droppedDuplicate, 1);
  assert.equal(res.report.droppedAnomaly, 1);
  assert.equal(res.report.droppedInvalid, 1);
  assert.equal(res.items[1].changePct, null);
  assert.equal(formatPctOrUnclear(res.items[1].changePct, 'zh'), UNCLEAR_ZH);
  assert.equal(formatPctOrUnclear(res.items[1].changePct, 'en'), UNCLEAR_EN);
  assert.ok(res.report.unclearFields.some(f => f.includes('创业板指')));
});

test('Eastmoney quote marks missing fields as unclear and catches high < low anomaly', () => {
  const quote = parseEastmoneyQuote({
    data: {
      f57: '000001',
      f58: '上证指数',
      f59: 2,
      f43: 3674.49,
      f44: 3500.0, // high < low anomaly
      f45: 3600.0,
      f46: 3600.54,
      f60: 3606.49,
      f47: 643970960,
      f48: 1094820262234.3,
      f50: 1.25,
      f86: Math.floor(Date.UTC(2026, 10, 30, 7, 0, 0) / 1000),
      f162: '-',
      f167: '-',
      f168: 1.32,
      f169: 68.0,
      f170: 1.89,
      f171: 2.27,
      f116: 64447419189753.81,
      f117: null,
    },
  }, '1.000001', NOW_MS);

  assert.equal(quote.high, null);
  assert.equal(quote.low, null);
  assert.equal(quote.peDynamic, null);
  assert.equal(quote.pbRatio, null);
  assert.equal(quote.floatMarketCap, null);
  assert.equal(quote.updatedAtMinute, '2026-11-30 15:00');
  assert.equal(quote.report.droppedAnomaly, 1);
  assert.equal(formatNumOrUnclear(quote.peDynamic, 'zh'), UNCLEAR_ZH);
  assert.equal(formatAmountOrUnclear(quote.floatMarketCap, 'zh'), UNCLEAR_ZH);
});

test('Eastmoney K-line cleansing drops invalid/anomalous/duplicate bars and computes MA5', () => {
  const klines = [
    '2026-11-24,100.00,102.00,103.00,99.00,1000,101000,4.0,2.0,2.0,0.5',
    '2026-11-25,102.00,104.00,105.00,101.00,1200,124000,3.9,1.96,2.0,0.6',
    '2026-11-25,102.00,104.50,105.00,101.00,1200,124000,3.9,2.45,2.5,0.6', // duplicate date
    '2026-11-26,105.00,103.00,101.00,106.00,1000,100000,0,0,0,0', // anomaly: high < low
    'bad-row', // invalid
    '2026-11-27,104.00,106.00,107.00,103.00,-50,100000,0,0,0,0', // anomaly: negative volume
    '2026-11-28,106.00,108.00,109.00,105.00,1500,162000,3.8,1.88,2.0,0.7',
    '2026-11-29,108.00,110.00,111.00,107.00,1600,176000,3.7,1.85,2.0,0.8',
    '2026-11-30,110.00,112.00,113.00,109.00,1700,190000,3.6,1.82,2.0,0.9',
  ];
  const series = parseEastmoneyKlines({
    data: { code: '600519', name: '贵州茅台', decimal: 2, preKPrice: 100, klines },
  }, '1.600519', 'day', NOW_MS);

  assert.equal(series.candles.length, 5);
  assert.equal(series.report.droppedDuplicate, 1);
  assert.equal(series.report.droppedAnomaly, 2);
  assert.equal(series.report.droppedInvalid, 1);
  assert.equal(series.candles[3].ma5, null);
  // (102 + 104.5 + 108 + 110 + 112) / 5 = 107.3
  assert.equal(series.candles[4].ma5, 107.3);

  const draft = buildStockAnalysisDraft(
    parseEastmoneyQuote({ data: { f57: '600519', f58: '贵州茅台', f59: 2, f43: 112, f86: Math.floor(NOW_MS / 1000) } }, '1.600519', NOW_MS),
    series,
    'trend',
    'zh',
  );
  assert.match(draft, /贵州茅台/);
  assert.match(draft, /不清楚/);
  assert.match(draft, /数据清洗/);
});

test('Tiantian Fund parser cleanses NAV history, holdings, and marks missing fields unclear', () => {
  const fund = parseTiantianFundDetail(
    {
      Datas: {
        FCODE: '110022',
        SHORTNAME: '易方达消费行业股票A',
        FTYPE: '股票型',
        DWJZ: '2.968',
        LJJZ: '2.968',
        FSRQ: '2026-11-30',
        RZDF: '0.61',
        SYL_Y: '3.38',
        RANKM: '438',
        MSC: '1126',
        SYL_3Y: '--',
        RISKLEVEL: '4',
        SGZT: '开放申购',
        SHZT: '开放赎回',
        SOURCERATE: '1.50%',
        RATE: '0.15%',
        MINSG: '10',
        ENDNAV: '10108528770.35',
        JJGS: '易方达基金',
        JJJL: '萧楠',
      },
    },
    {
      Datas: [
        { FSRQ: '2026-11-30', DWJZ: '2.9680', LJJZ: '2.9680', JZZZL: '0.61' },
        { FSRQ: '2026-11-30', DWJZ: '2.9680', LJJZ: '2.9680', JZZZL: '0.61' }, // duplicate
        { FSRQ: '2026-11-27', DWJZ: '-1.000', LJJZ: '2.9500', JZZZL: '0.31' }, // anomaly
        { FSRQ: '2026-11-26', DWJZ: '2.9410', LJJZ: '2.9410', JZZZL: '-0.91' },
      ],
    },
    {
      Datas: {
        fundStocks: [
          { GPDM: '600519', GPJC: '贵州茅台', JZBL: '9.96', NEWTEXCH: '1', PCTNVCHGTYPE: '增持', PCTNVCHG: '0.19', INDEXNAME: '食品饮料' },
          { GPDM: '600519', GPJC: '贵州茅台', JZBL: '9.96', NEWTEXCH: '1' }, // duplicate
        ],
      },
    },
    '110022',
    NOW_MS,
  );
  assert.equal(fund.history.length, 2);
  assert.equal(fund.holdings.length, 1);
  assert.equal(fund.holdings[0].secid, '1.600519');
  assert.equal(fund.return3m, null);
  assert.equal(fund.report.droppedDuplicate, 2);
  assert.equal(fund.report.droppedAnomaly, 1);
  assert.ok(fund.report.unclearFields.includes('近3月收益'));
  const draft = buildFundAnalysisDraft(fund, 'zh');
  assert.match(draft, /易方达消费行业股票A/);
  assert.match(draft, /近3月 不清楚/);
});

test('Tiantian Fund parser falls back to CORS-enabled summary endpoint when detail endpoint is unavailable', () => {
  const fund = parseTiantianFundDetail(
    null,
    { Datas: [{ FSRQ: '2026-11-30', DWJZ: '2.9680', LJJZ: '2.9680', JZZZL: '0.61' }] },
    { Datas: { fundStocks: [{ GPDM: '600519', GPJC: '贵州茅台', JZBL: '9.96', NEWTEXCH: '1' }] } },
    '110022',
    NOW_MS,
    { Datas: [{ FCODE: '110022', SHORTNAME: '易方达消费行业股票A', PDATE: '2026-11-30', NAV: '2.9680', ACCNAV: '2.9680', NAVCHGRT: '0.61' }] },
  );
  assert.equal(fund.name, '易方达消费行业股票A');
  assert.equal(fund.unitNav, 2.968);
  assert.equal(fund.dailyChangePct, 0.61);
  assert.equal(fund.history.length, 1);
  assert.equal(fund.holdings.length, 1);
  assert.equal(fund.manager, null);
  assert.ok(fund.report.unclearFields.includes('基金经理'));
});

test('CLS telegraph and SZSE/SSE exchange notices cleanse ads, bad links, and deduplicate across feeds', () => {
  const ctime = Math.floor(Date.UTC(2026, 10, 30, 12, 30, 0) / 1000);
  const clsHtml = `<html><script id="__NEXT_DATA__">${JSON.stringify({
    props: {
      pageProps: {
        roll_data: [
          { id: 1, title: '', brief: '财联社11月30日电，中概股指数上涨1%。', ctime, level: 'B', is_ad: 0, shareurl: 'https://api3.cls.cn/share/article/1', subjects: [{ subject_name: '中概股' }] },
          { id: 2, title: '', brief: '财联社11月30日电，中概股指数上涨1%。', ctime, level: 'C', is_ad: 0, shareurl: 'https://api3.cls.cn/share/article/2' }, // duplicate fingerprint
          { id: 3, title: '推广广告', brief: '广告内容', ctime, is_ad: 1, shareurl: 'https://api3.cls.cn/share/article/3' }, // ad anomaly
          { id: 4, title: '非法外链测试', brief: '正文', ctime, is_ad: 0, shareurl: 'javascript:alert(1)' },
        ],
      },
    },
  })}</script></html>`;

  const cls = parseClsTelegraphHtml(clsHtml, NOW_MS);
  assert.equal(cls.items.length, 2);
  assert.equal(cls.report.droppedDuplicate, 1);
  assert.equal(cls.report.droppedAnomaly, 1);
  assert.equal(cls.items[0].importance, 'high');
  assert.equal(cls.items[1].url, null);

  const szse = parseSzseNotices({
    data: [
      { id: 'a1', title: '润和软件：股票交易异常波动公告', publishTime: '2026-11-30 20:39:07', secCode: ['300339'], secName: ['润和软件'], attachPath: '/disc/disk03/test.PDF' },
      { id: 'a2', title: '润和软件：股票交易异常波动公告', publishTime: '2026-11-30 20:39:55', secCode: ['300339'], secName: ['润和软件'], attachPath: '/disc/disk03/test.PDF' }, // same minute duplicate
    ],
  }, NOW_MS);
  assert.equal(szse.items.length, 1);
  assert.equal(szse.report.droppedDuplicate, 1);
  assert.equal(szse.items[0].importance, 'high');
  assert.equal(szse.items[0].publishedAtMinute, '2026-11-30 20:39');

  const sse = parseEastmoneySseNotices({
    data: {
      list: [
        { art_code: 'AN202611301832225343', title_ch: '中芯国际:港股公告:翌日披露报表', display_time: '2026-11-30 22:03:06:762', codes: [{ stock_code: '688981', short_name: '中芯国际' }], columns: [{ column_name: '其他' }] },
      ],
    },
  }, NOW_MS);
  assert.equal(sse.items.length, 1);
  assert.equal(sse.items[0].publishedAtMinute, '2026-11-30 22:03');

  const merged = mergeAndDeduplicateFlashes([cls, szse, sse]);
  assert.equal(merged.items.length, 4);
  assert.equal(merged.items[0].source, 'sse_notice');
  const draft = buildFlashAnalysisDraft(merged.items[0], 'zh');
  assert.match(draft, /中芯国际/);
});
