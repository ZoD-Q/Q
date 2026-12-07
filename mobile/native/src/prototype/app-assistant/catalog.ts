export type AppLocale = 'zh' | 'en';
export type AppCopy = readonly [string, string];
export const MODULE_IDS = ['chat', 'history', 'market-data', 'data-service', 'insurance', 'finance', 'wallet', 'plugins', 'plugin-workbench', 'keys', 'social', 'profile'] as const;
export type ModuleId = typeof MODULE_IDS[number];
const RETIRED_MODULE_TITLES = {
  installments: ['分期', 'Installments'],
  video: ['视频创作', 'Video studio'],
  creators: ['创作者广场', 'Creator feed'],
} as const;
export type RetiredModuleId = keyof typeof RETIRED_MODULE_TITLES;
export type AppModule = {
  id: ModuleId;
  title: AppCopy;
  summary: AppCopy;
  limits: AppCopy;
  access: 'public' | 'sign-in' | 'provider-connection';
  assistantRead: boolean;
};

/** Public product facts, not proof of a user's permissions or a deployed backend. */
export const APP_MODULES: readonly AppModule[] = [
  { id: 'chat', title: ['小Q对话', 'Chat with Q'], access: 'sign-in', assistantRead: false,
    summary: ['提问、解释金融知识、研究公开资料，并继续已有 AI 对话。', 'Ask questions, explain financial concepts and research public material in an AI conversation.'],
    limits: ['AI 需要登录、分享许可及可用模型；不默认读取其他对话或本地财务记录。', 'AI requires sign-in, sharing consent and an available model; other chats and local financial notes are not read automatically.'] },
  { id: 'history', title: ['历史对话', 'Chat history'], access: 'sign-in', assistantRead: false,
    summary: ['查看、打开和继续自己的 AI 历史对话。', 'View, open and continue your AI conversations.'],
    limits: ['本助手只提供入口，不跨对话搜索或读取私密正文。', 'This assistant offers navigation, not cross-chat searches or access to private message bodies.'] },
  { id: 'market-data', title: ['金融数据', 'Financial data'], access: 'public', assistantRead: true,
    summary: ['查询 BTC/ETH/SOL 链上美元参考价、全球上市公司候选与公开财务数据、财经新闻样本；新版服务支持SEC主文件HTML片段阅读。', 'Query BTC/ETH/SOL on-chain USD references, global listing candidates, public company financials and financial news samples. Updated services support SEC primary HTML excerpts.'],
    limits: ['公开公司目录并非全球完整名录，上市状态需核实；财务数值限实际取得的 SEC 标准 XBRL，原文需独立版本协商且仅限已读取片段；不含完整研报、PDF解析或股票报价。新闻源可能限流，商用源未接通。', 'Listings need verification. SEC XBRL and negotiated HTML excerpts are partial, without full reports or stock quotes. No PDF parsing. News may be rate limited; commercial feeds are not connected.'] },
  { id: 'data-service', title: ['数据服务', 'Data service'], access: 'sign-in', assistantRead: false,
    summary: ['按次购买市场快照、公司公告检索与新闻样本分析，交付失败自动退回演示额度。', 'Buy market snapshots, filings lookups and news samples per use; failed deliveries refund the demo credit automatically.'],
    limits: ['当前为本地演示账本，不接真实支付、不扣真实资金；购买记录仅保存在本次会话。', 'A local demo ledger: no real payments or funds, and orders live only in this session.'] },
  { id: 'insurance', title: ['保险', 'Insurance'], access: 'public', assistantRead: true,
    summary: ['搜索险种，比较最多三类保障方向，查看投保前问题、理赔材料参考及官方信息入口。', 'Search coverage types, compare up to three coverage purposes, and read preparation questions, claim-document guidance and official sources.'],
    limits: ['知识导航不是在售产品清单；不报价、投保、核保、收款或办理理赔，人工客服未接通。', 'An educational guide, not live products. No quotes, applications, underwriting, payments, claims handling or connected live support.'] },
  { id: 'finance', title: ['理财资料', 'Investment information'], access: 'public', assistantRead: false,
    summary: ['浏览机构与产品公开资料，按页面提供的字段阅读和对比。', 'Browse and compare public provider and product information using the fields shown on the page.'],
    limits: ['非实时产品库存；不开户、下单或保证收益，广告不作为推荐依据。', 'Not live product inventory. No account opening, orders or guaranteed returns; ads are not evidence for recommendations.'] },
  { id: 'wallet', title: ['钱包', 'Wallet'], access: 'sign-in', assistantRead: false,
    summary: ['查看独立港币支付余额和充值订单；模拟银行账户与原有银行对话保留在单独入口。', 'View the separate HKD payment balance and funding orders; simulated bank accounts and their existing bank-chat flow remain in a separate entry.'],
    limits: ['银行插件 HKD/QDC 为模拟资金；支付充值需服务端开通并核实入账。主助手不读取账户、创建付款或执行转账。', 'Bank-plugin HKD and QDC are simulated. Payment funding requires an enabled backend and verified credit. This assistant does not read accounts, create payments or transfer funds.'] },
  { id: 'plugins', title: ['插件', 'Plugins'], access: 'provider-connection', assistantRead: false,
    summary: ['查看银行插件、金融插件与目录参考；金融插件提供同花顺、金十、Massive、Alpha Vantage、Twelve Data、CoinGecko的个人连接入口；新版增加Tavily搜索和独立FRED临时研究。', 'Browse bank plugins, financial plugins and references. Connect iFinD, Jin10, Massive, Alpha Vantage, Twelve Data or CoinGecko personally. Updated services add Tavily search and separate temporary FRED research.'],
    limits: ['目录出现不代表已连接或已授权；按服务端实际版本和个人权限使用。FRED查询与结果不进缓存、聊天历史或模型；新增源码不等于已部署。收费、行情延迟与配额由服务方决定，主助手不会读取密钥或自动执行交易。', 'A catalog entry is not a connection or authorization. Use the deployed version and actual permissions. FRED queries/results never enter caches, chat history or model context; new source code does not mean deployment. Fees, delays and quotas belong to the provider; this assistant does not read keys or execute trades.'] },
  { id: 'plugin-workbench', title: ['插件工作台', 'Plugin workbench'], access: 'public', assistantRead: false,
    summary: ['整理插件连接信息和标准接入材料，并前往添加个人连接。', 'Prepare standard plugin connection information and integration materials, then open personal connection setup.'],
    limits: ['不代替服务方部署、授权或公开上架，也不是使用插件的注册门槛。', 'Does not deploy, authorize or publicly list a service, and is not a registration gate for plugin use.'] },
  { id: 'keys', title: ['API 工作台', 'API workbench'], access: 'provider-connection', assistantRead: false,
    summary: ['管理个人可灵连接、填写视频生成任务并查询已提交任务。', 'Manage personal Kling connections, prepare generation tasks and check submitted tasks.'],
    limits: ['需要 Q 登录、供应商权限和提交确认；主助手不能读取密钥或承诺生成成功。', 'Requires Q sign-in, provider access and submission confirmation; the assistant cannot read keys or promise successful generation.'] },
  { id: 'social', title: ['好友与消息', 'Friends and messages'], access: 'sign-in', assistantRead: false,
    summary: ['管理好友申请，进入一对一聊天、阅后消息和关系设置。', 'Manage friend requests, one-to-one chats, disappearing messages and relationship settings.'],
    limits: ['主助手不读取私聊、不自动发信；没有系统离线推送或端到端加密承诺。', 'The assistant does not read private chats or send messages automatically; OS offline push and end-to-end encryption are not provided.'] },
  { id: 'profile', title: ['账号与设置', 'Account and settings'], access: 'sign-in', assistantRead: false,
    summary: ['打开个人资料、语言和主题等账号设置。', 'Open profile, language, theme and account settings.'],
    limits: ['主助手只提供入口，不修改密码、身份权限或账号状态。', 'This assistant offers navigation only; it does not change passwords, identity permissions or account status.'] },
];

export function isModuleId(value: unknown): value is ModuleId { return typeof value === 'string' && MODULE_IDS.some(id => id === value); }
export function isRetiredModuleId(value: unknown): value is RetiredModuleId {
  return typeof value === 'string' && Object.hasOwn(RETIRED_MODULE_TITLES, value);
}
export function retiredModuleMessage(id: RetiredModuleId, locale: AppLocale): string {
  const title = appCopy(RETIRED_MODULE_TITLES[id], locale);
  return locale === 'zh' ? `「${title}」已下线。` : `${title} has been retired.`;
}
export function appCopy(copy: AppCopy, locale: AppLocale): string { return copy[locale === 'zh' ? 0 : 1]; }
export function moduleDefinition(id: ModuleId): AppModule { return APP_MODULES.find(item => item.id === id)!; }

/** Concise context is safe to supply even when application-tool negotiation is unavailable. */
export function describeAppCapabilities(locale: AppLocale = 'en'): string {
  const intro = locale === 'zh'
    ? '小Q应用能力目录：以下是当前客户端的功能说明，不是账号权限或服务在线状态。先区分模块咨询、知识问题与执行请求。只有实际完成的工具结果能证明查询成功。只读应用工具限保险目录及公开市场资料，其余模块提供打开入口；打开页面不等于办理成功。不得读取其他私聊、本地财务记录、密钥或自动转账、发信、付费生成。广告不作证据。未部署的新协议或未知连接状态须明确说明。'
    : 'Q capability catalog: these are client feature facts, not account permissions or service health. Distinguish module questions, knowledge questions and action requests. Only completed tool results establish a successful query. App read tools cover insurance metadata and public markets; other modules provide navigation only. Opening a page is not completed business. Never read other private chats, local financial notes or keys, or automatically transfer, send messages or start paid generation. Ads are not evidence. State when tool negotiation or connection status is unavailable.';
  const entries = APP_MODULES.map(item => `${item.id}: ${appCopy(item.title, locale)}. ${appCopy(item.summary, locale)} ${appCopy(item.limits, locale)}`);
  const retirement = locale === 'zh' ? '分期、视频创作和创作者广场已下线。API 工作台保留个人可灵连接及任务。' : 'The Installments, Video studio and Creator feed pages have been retired. The API workbench handles personal Kling connections and tasks.';
  return [intro, retirement, ...entries].join('\n');
}
export const CAPABILITY_GUIDANCE = describeAppCapabilities('en');
