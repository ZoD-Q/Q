export type Category = 'installments' | 'insurance' | 'finance';
export type Copy = readonly [string, string];
export type Listing = {
  id: string; category: Category; company: Copy; title: Copy; kind: Copy;
  summary: Copy; eligibility: Copy; costs: Copy; risk: Copy; preparation: Copy[];
  url: string; sourceTitle: string; evidence: 'page' | 'search';
};
export const reviewedOn = '2026-12-01';
// Editorial snapshots of public information. No live quote, partnership or API authorization implied.
export const listings: readonly Listing[] = [
  {
    id: 'ccb-bill', category: 'installments', company: ['中国建设银行', 'China Construction Bank'],
    title: ['龙卡信用卡账单分期', 'Long Card bill installments'], kind: ['信用卡账单', 'Credit card bill'],
    summary: ['通过建行官方渠道了解信用卡账单分期；官网办理入口引导至手机银行。', 'Explore bill installments through CCB; the official entry directs users to mobile banking.'],
    eligibility: ['面向符合银行条件的持卡人；可分金额、期数和资格由银行确定。', 'For eligible cardholders; the bank determines the amount, term and eligibility.'],
    costs: ['官网不同历史页面存在门槛差异，不在小Q固化金额或费率；以本次官方报价和条款为准。', 'Historical pages differ. Amount limits and rates must be checked in the current official quote and terms.'],
    risk: ['分期属于信用卡还款安排；须核对总成本、提前结清和逾期责任。', 'Check total cost, early settlement and overdue obligations.'],
    preparation: [['查看本期账单及可分交易', 'Review the bill and eligible transactions'], ['核对总成本、期数和还款日期', 'Check total cost, term and due dates'], ['阅读官方业务条款', 'Read the official terms']],
    url: 'https://creditcard.ccb.com/chn/home/creditcard/installment/check/index.shtml', sourceTitle: '中国建设银行 · 账单分期', evidence: 'page',
  },
  {
    id: 'cmb-bill', category: 'installments', company: ['招商银行', 'China Merchants Bank'],
    title: ['信用卡账单分期', 'Credit card bill installments'], kind: ['信用卡账单', 'Credit card bill'],
    summary: ['招商银行官方提供账单分期介绍及业务条款。', 'CMB publishes a bill installment introduction and terms.'],
    eligibility: ['持卡人及交易须符合银行规定，具体以官方实时评估为准。', 'Cardholders and transactions must meet the bank’s criteria and current assessment.'],
    costs: ['实际利率取决于官方评估；单期利率不能直接当作年化利率。', 'The actual rate depends on the bank’s assessment; a per-period rate is not an annual rate.'],
    risk: ['需阅读提前结清、违约及剩余债务处理条款。', 'Review early repayment, default and outstanding debt provisions.'],
    preparation: [['查看官方账单及可分金额', 'Check the official bill and eligible amount'], ['核对还款方式及年化成本', 'Check repayment method and annualized cost'], ['确认提前结清规则', 'Review early settlement rules']],
    url: 'https://cc.cmbchina.com/content/loan/zdfqtk.htm', sourceTitle: '招商银行 · 账单分期条款及细则', evidence: 'search',
  },
  {
    id: 'pingan-insurance', category: 'insurance', company: ['中国平安', 'Ping An'],
    title: ['平安保险商城', 'Ping An insurance catalog'], kind: ['综合保险目录', 'Insurance catalog'],
    summary: ['官方商城提供意外、旅游、健康、家财等保险分类。本条为目录入口，不是单一保险产品。', 'The official catalog lists accident, travel, health and home insurance. This entry is a catalog, not one policy.'],
    eligibility: ['年龄、职业、健康告知、保障地区及承保主体需在具体产品中核对。', 'Check age, occupation, health disclosures, territory and insurer for the selected policy.'],
    costs: ['保费依方案、保障期限和投保资料计算；不以宣传起价代替个人报价。', 'Premiums depend on plan, duration and applicant details; advertised starting prices are not personal quotes.'],
    risk: ['核对责任免除、等待期、免赔额、赔付比例与理赔资料。', 'Check exclusions, waiting periods, deductibles, payout ratios and claim documents.'],
    preparation: [['选择具体产品及承保公司', 'Select the policy and insurer'], ['阅读条款和责任免除', 'Read terms and exclusions'], ['核对生效时间与保障地区', 'Check effective date and territory']],
    url: 'https://baoxian.pingan.com/product/', sourceTitle: '平安保险商城 · 保险产品', evidence: 'page',
  },
  {
    id: 'picc-insurance', category: 'insurance', company: ['中国人民财产保险', 'PICC Property and Casualty'],
    title: ['人保财险服务大厅', 'PICC service portal'], kind: ['综合保险目录', 'Insurance catalog'],
    summary: ['官方服务大厅提供保险产品和服务入口，可继续查看旅游、意外等分类。', 'The official portal provides product and service entries including travel and accident categories.'],
    eligibility: ['本条为机构服务入口；具体产品条件和是否在售须在官方页面确认。', 'This is a provider portal. Confirm eligibility and availability on the selected product’s official page.'],
    costs: ['小Q未获取核保或报价接口，保费和保额在官方渠道查询。', 'Q has no underwriting or quoting API; check premiums and limits with the provider.'],
    risk: ['不同产品责任不同，目录分类不能代表已经获得保障。', 'Coverage varies by policy; browsing a category does not provide insurance.'],
    preparation: [['确定出行或保障场景', 'Identify the coverage scenario'], ['查看投保须知和具体条款', 'Read application guidance and policy terms'], ['向官方确认承保及理赔条件', 'Confirm underwriting and claims conditions']],
    url: 'https://property.picc.com/piccinternal/', sourceTitle: '中国人保财险 · 服务大厅', evidence: 'search',
  },
  {
    id: 'efund-000009', category: 'finance', company: ['易方达基金', 'E Fund'],
    title: ['易方达天天理财货币A', 'E Fund Daily Money Market A'], kind: ['货币基金 · 000009', 'Money market fund · 000009'],
    summary: ['基金代码000009，官方详情提供基本信息、费用、公告及风险揭示。', 'Fund 000009; the official page provides fund information, fees, disclosures and risks.'],
    eligibility: ['通过具备相应资格的销售渠道办理，账户、适当性及申赎状态由渠道确认。', 'Use an authorized distribution channel; account, suitability and trading status are confirmed there.'],
    costs: ['需核对管理费、托管费、销售服务费及相关优惠公告；小Q不提供实时收益报价。', 'Check management, custody and service fees and any current discounts. Q does not provide live yield quotes.'],
    risk: ['货币基金不是银行存款，不保证盈利或最低收益；赎回可能受流动性等条件影响。', 'Money market funds are not deposits or guaranteed returns. Liquidity may affect redemption.'],
    preparation: [['阅读产品资料概要和招募说明书', 'Read the product summary and prospectus'], ['核对风险匹配与费用', 'Check suitability and fees'], ['查看最新申赎公告', 'Check current subscription and redemption notices']],
    url: 'https://www.efunds.com.cn/fund/000009_org.shtml', sourceTitle: '易方达基金 · 000009基金详情', evidence: 'page',
  },
  {
    id: 'chinaamc-003003', category: 'finance', company: ['华夏基金', 'China Asset Management'],
    title: ['华夏现金增利货币A/E', 'ChinaAMC Cash Income Money Market A/E'], kind: ['货币基金 · 003003', 'Money market fund · 003003'],
    summary: ['官方页面展示华夏现金增利货币A/E及代码003003，提供基金资料和公告入口。', 'The official page lists the A/E share class, code 003003, with fund information and announcements.'],
    eligibility: ['须核对所选份额、销售渠道、账户及适当性要求，不能用目录浏览代替开户。', 'Check share class, distributor, account and suitability requirements; browsing is not account opening.'],
    costs: ['费率及交易规则以最新产品资料和销售渠道为准；历史收益不作为未来报价。', 'Current disclosures and the distributor determine fees and trading rules; historical returns are not forecasts.'],
    risk: ['基金投资存在风险，七日年化收益率不是承诺收益，也不代表存款利率。', 'Funds involve risk. Seven-day annualized yield is not a guaranteed return or deposit rate.'],
    preparation: [['核对基金代码及份额类别', 'Check fund code and share class'], ['查看费用和产品资料概要', 'Read fees and the product summary'], ['确认申赎状态及到账规则', 'Check trading status and settlement rules']],
    url: 'https://www.chinaamc.com/fund/003003/index.shtml', sourceTitle: '华夏基金 · 003003基金详情', evidence: 'page',
  },
  {
    id: 'thfund-000198', category: 'finance', company: ['天弘基金', 'Tianhong Asset Management'],
    title: ['天弘余额宝货币', 'Tianhong Yu\'ebao Money Market'], kind: ['货币基金 · 000198', 'Money market fund · 000198'],
    summary: ['官方页面提供天弘余额宝货币（000198）的基金资料、净值与公告入口。', 'The official page provides fund information, net value and announcements for 000198.'],
    eligibility: ['通过具备基金销售资格的渠道办理，账户、适当性及申赎状态由该渠道确认。', 'Use a licensed distributor; account, suitability and trading status are confirmed there.'],
    costs: ['管理费、托管费、销售服务费以最新产品资料为准；七日年化不是承诺收益。', 'Fees follow the latest disclosures; the seven-day annualized figure is not a guaranteed return.'],
    risk: ['货币基金不是银行存款，不保证本金或收益；快速赎回额度与到账时间以渠道规则为准。', 'Money market funds are not deposits and do not guarantee principal or return; fast-redemption limits follow the distributor’s rules.'],
    preparation: [['核对基金代码 000198 及份额', 'Check code 000198 and share class'], ['阅读产品资料概要与费用', 'Read the product summary and fees'], ['查看快速赎回限额', 'Check fast-redemption limits']],
    url: 'https://www.thfund.com.cn/fund/000198.html', sourceTitle: '天弘基金 · 000198基金详情', evidence: 'page',
  },
  {
    id: 'efund-110017', category: 'finance', company: ['易方达基金', 'E Fund'],
    title: ['易方达增强回报债券A', 'E Fund Enhanced Return Bond A'], kind: ['债券基金 · 110017', 'Bond fund · 110017'],
    summary: ['官方页面提供易方达增强回报债券A（110017）的基金资料、费率与公告入口。', 'The official page provides fund information, fees and announcements for 110017.'],
    eligibility: ['须核对风险等级与自身承受能力，并通过具备资格的销售渠道办理。', 'Check the risk rating against your tolerance and use a licensed distributor.'],
    costs: ['申购费、赎回费、管理费与托管费以最新费率表和渠道优惠为准。', 'Subscription, redemption, management and custody fees follow the current fee table and distributor discounts.'],
    risk: ['债券基金持有债券等资产，净值会波动，可能亏损；不保本、不承诺收益。', 'Bond funds hold bonds and other assets; net value fluctuates and losses are possible. No principal or return guarantee.'],
    preparation: [['阅读基金合同与招募说明书', 'Read the contract and prospectus'], ['核对风险等级与持有期', 'Check risk rating and holding period'], ['确认赎回费与到账时间', 'Confirm redemption fees and settlement']],
    url: 'https://www.efunds.com.cn/fund/110017.shtml', sourceTitle: '易方达基金 · 110017基金详情', evidence: 'page',
  },
  {
    id: 'efund-005827', category: 'finance', company: ['易方达基金', 'E Fund'],
    title: ['易方达蓝筹精选混合A', 'E Fund Blue Chip Selected Mixed A'], kind: ['混合基金 · 005827', 'Mixed fund · 005827'],
    summary: ['官方页面提供易方达蓝筹精选混合A（005827）的基金资料、费率与公告入口。', 'The official page provides fund information, fees and announcements for 005827.'],
    eligibility: ['混合基金波动较大，须完成风险测评并确认与自身承受能力匹配。', 'Mixed funds are more volatile; complete the risk assessment and confirm suitability.'],
    costs: ['申购、赎回、管理与托管费用以最新资料为准；渠道折扣会改变实际成本。', 'Fees follow the latest disclosures; distributor discounts change the effective cost.'],
    risk: ['股票仓位使净值波动明显，可能出现较大回撤；历史业绩不代表未来。', 'Equity exposure makes net value volatile with possible drawdowns; past performance does not predict future results.'],
    preparation: [['阅读基金合同与风险揭示', 'Read the contract and risk disclosures'], ['核对持仓风格与波动', 'Review holdings style and volatility'], ['设定持有期限与止损预期', 'Set a holding horizon and expectations']],
    url: 'https://www.efunds.com.cn/fund/005827.shtml', sourceTitle: '易方达基金 · 005827基金详情', evidence: 'page',
  },
  {
    id: 'chinaamc-000051', category: 'finance', company: ['华夏基金', 'China Asset Management'],
    title: ['华夏沪深300ETF联接A', 'ChinaAMC CSI 300 ETF Feeder A'], kind: ['指数基金 · 000051', 'Index fund · 000051'],
    summary: ['官方页面提供华夏沪深300ETF联接A（000051）的基金资料、跟踪标的与公告入口。', 'The official page provides fund information, tracked index and announcements for 000051.'],
    eligibility: ['指数基金跟踪误差与费率会影响长期结果，须核对份额类别与销售渠道。', 'Tracking error and fees affect long-term results; check share class and distributor.'],
    costs: ['管理费、托管费及申购赎回费以最新资料为准；联接基金另有目标 ETF 相关费用。', 'Management, custody and trading fees follow the latest disclosures; feeder funds also bear underlying ETF costs.'],
    risk: ['指数下跌时基金净值同步下跌，可能长期亏损；指数收益不构成承诺。', 'Net value falls with the index and may lose money over time; index returns are not guaranteed.'],
    preparation: [['确认跟踪指数与成分', 'Confirm the tracked index and constituents'], ['比较同类联接基金费率', 'Compare feeder-fund fees'], ['了解申赎与到账规则', 'Check trading and settlement rules']],
    url: 'https://www.chinaamc.com/fund/000051/index.shtml', sourceTitle: '华夏基金 · 000051基金详情', evidence: 'page',
  },
  {
    id: 'chinaamc-001011', category: 'finance', company: ['华夏基金', 'China Asset Management'],
    title: ['华夏希望债券A', 'ChinaAMC Hope Bond A'], kind: ['债券基金 · 001011', 'Bond fund · 001011'],
    summary: ['官方页面提供华夏希望债券A（001011）的基金资料、费率与公告入口。', 'The official page provides fund information, fees and announcements for 001011.'],
    eligibility: ['债券基金同样存在净值波动，须核对风险等级与持有安排。', 'Bond funds also fluctuate; check the risk rating and holding plan.'],
    costs: ['申购、赎回、管理与托管费用以最新资料和渠道规则为准。', 'Subscription, redemption, management and custody fees follow current disclosures and distributor rules.'],
    risk: ['利率与信用变化会影响债券价格，净值可能下跌；不保本。', 'Rate and credit changes affect bond prices and net value may fall; principal is not guaranteed.'],
    preparation: [['阅读招募说明书与风险揭示', 'Read the prospectus and risk disclosures'], ['核对久期与信用等级', 'Check duration and credit quality'], ['确认赎回费规则', 'Confirm redemption fee rules']],
    url: 'https://www.chinaamc.com/fund/001011/index.shtml', sourceTitle: '华夏基金 · 001011基金详情', evidence: 'page',
  },
];

export function trustedSource(url: string): boolean {
  try { const parsed = new URL(url); return parsed.protocol === 'https:' && !parsed.username && !parsed.password && listings.some(item => item.url === url); }
  catch { return false; }
}
export function findListings(category: Category, query: string): Listing[] {
  const term = query.trim().toLocaleLowerCase();
  return listings.filter(item => item.category === category && [item.title, item.company, item.kind].flat().join(' ').toLocaleLowerCase().includes(term));
}
