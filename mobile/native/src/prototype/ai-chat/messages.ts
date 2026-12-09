type Translate = (zh: string, en: string) => string;
export function chatErrorMessage(code: string, text: Translate, canResumeAppResult = false) {
  if (['APP_EXPLANATION_FAILED', 'APP_ANALYSIS_TIMEOUT', 'APP_ANALYSIS_BUSY'].includes(code) && !canResumeAppResult) return text('这条记录的分析未完成，已取得的资料与来源仍保留。可以重新整理原问题，发送后再查询。', 'This record has no completed analysis. Its material and sources are preserved. Prepare and send the original question to look it up again.');
  switch (code) {
    case 'DRAFT_NOT_EMPTY': return text('输入框里还有未发送的内容。请先发送或整理草稿，再恢复原问题。', 'There is an unsent draft. Send or clear it before preparing the original question.');
    case 'APP_CONTEXT_TOO_LARGE': return text('本次问题与资料超出发送上限，已取得的资料保留在上方。请缩短问题或选择更少资料后重新提问。', 'This question and its material exceed the send limit. Retrieved material is kept above; shorten the question or select less material before asking again.');
    case 'APP_EXPLANATION_FAILED': return text('资料已保留，分析暂时中断。可以继续分析，无需重新查询。', 'The material is preserved. Continue the interrupted analysis without repeating the lookup.');
    case 'APP_ANALYSIS_TIMEOUT': return text('分析等待超时。资料已保留，可以稍后继续分析。', 'Analysis timed out. The material is preserved; you can continue later.');
    case 'APP_ANALYSIS_BUSY': return text('分析服务暂时繁忙。资料已保留，请稍后继续分析。', 'The analysis service is busy. The material is preserved; continue shortly.');
    case 'APP_QUERY_TIMEOUT': return text('来源响应超时，本次资料尚未读取完整。可以稍后重新查询。', 'The source timed out before the lookup finished. You can try the lookup again later.');
    case 'APP_QUERY_INTERRUPTED': return text('应用查询已中断；已有资料仍保留。不会自动重新查询，需要更新时请重新提出查询。', 'The app query was interrupted. Existing material is kept; request a new lookup if needed.');
    case 'APP_RESULT_RELOAD': return text('原记录已保留。可以重新整理原问题，发送后再查询。', 'The original record is preserved. Prepare and send the original question to look it up again.');
    case 'LOCAL_FINANCE_PRIVATE': return text('本地财务记录不会发送到云端。请新建 AI 问答，并重新填写要分享的问题。', 'Local financial notes cannot be sent to the cloud. Start a new AI question and enter only what you want to share.');
    case 'LOCAL_FINANCE_LIMIT': return text('这段本地记录已满，请新建财务任务继续。现有记录仍保留在本次会话。', 'This local task is full. Start a new financial task; existing notes remain available for this session.');
    case 'FINANCE_MESSAGE_TOO_LONG': return text('问题加上财务问答说明超过本次长度上限，请缩短后发送。', 'The question plus financial guidance exceeds this request’s length limit. Please shorten it.');
    case 'UNAUTHORIZED': return text('登录已过期，请重新登录后继续。', 'Your session expired. Sign in again to continue.');
    case 'INVALID_CREDENTIALS': return text('账号或密码不正确。', 'The handle or password is incorrect.');
    case 'HANDLE_TAKEN': return text('这个账号已被使用，请换一个。', 'This handle is already in use.');
    case 'CONTENT_BLOCKED': return text('这段内容未通过基础安全检查，请修改后重试。', 'This content did not pass the basic safety check. Edit it and try again.');
    case 'ACCOUNT_SUSPENDED': return text('此账号已暂停使用，请通过设置中的反馈邮箱联系处理。', 'This account is suspended. Contact the feedback address in Settings.');
    case 'AI_NOT_CONFIGURED': return text('服务端还没有配置 DeepSeek，暂时无法开始对话。', 'DeepSeek is not configured on the server yet.');
    case 'FREE_CHAT_LIMIT': return text('本聊天的免费额度已用完。可以新建聊天，或开通会员继续。', 'This chat reached its free limit. Start a new chat or open membership to continue.');
    case 'MEMBERSHIP_REQUIRED': return text('开通小Q会员后即可使用这项功能。', 'Open Q membership to use this feature.');
    case 'MEMBERSHIP_CLIENT_UPDATE_REQUIRED': return text('更新小Q后即可使用免费对话。', 'Update Q to use free chat.');
    case 'CHAT_TURN_PENDING': return text('上一条消息还在确认，可以稍后重试。', 'The message is still being confirmed. Retry shortly.');
    case 'AI_STATUS_CHECKING': return text('正在检查 Q 对话配置，请稍候再发送。', 'Checking the Q chat configuration. Try sending again shortly.');
    case 'AI_AUTH_ERROR': return text('DeepSeek 服务凭据当前不可用，请联系管理员。', 'The DeepSeek service credentials are unavailable. Contact the administrator.');
    case 'AI_QUOTA_EXCEEDED': return text('DeepSeek 账户额度不足，请联系管理员后重试。', 'The DeepSeek account has insufficient credit. Contact the administrator.');
    case 'AI_RATE_LIMITED': case 'AI_BUSY': case 'RATE_LIMITED': return text('请求较多，请稍后再试。', 'Too many requests. Try again shortly.');
    case 'AI_TIMEOUT': case 'REQUEST_TIMEOUT': return text('等待回答超时。已收到的内容保留，可以手动重试。', 'The answer timed out. Received text is preserved; you can retry manually.');
    case 'MESSAGE_TOO_LONG': return text('单条消息最多 12,000 个字符，请缩短后发送。', 'A message can contain up to 12,000 characters. Shorten it and try again.');
    case 'HISTORY_SAVE_FAILED': return text('这次回答因聊天记录同步失败而未开始。同步成功后，请重试回答。', 'This answer did not start because history sync failed. Retry the answer after sync succeeds.');
    case 'VALIDATION_ERROR': return text('输入内容不符合要求，请检查长度与格式。', 'Check the input length and format.');
    case 'INVALID_RESPONSE': case 'INCOMPLETE_RESPONSE': case 'AI_UPSTREAM_ERROR': return text('回答未完整返回。已收到的内容保留，请手动重试。', 'The answer did not finish. Received text is preserved; retry manually.');
    case 'RESPONSE_TOO_LARGE': return text('回答超出本次接收范围，已保留收到的部分。', 'The answer exceeded this session’s receive limit. Received text is preserved.');
    case 'STORAGE_ERROR': return text('无法安全保存登录状态，请重试。', 'Unable to securely save the session. Try again.');
    case 'LOGOUT_UNCONFIRMED': return text('已退出本机，服务端注销尚未确认。', 'Signed out locally; server-side revocation is not confirmed.');
    case 'INSECURE_API_URL': return text('服务地址配置不安全，请使用 HTTPS 或本地开发地址。', 'Use an HTTPS API URL or an approved local development address.');
    case 'CANCELLED': return text('已停止接收回答。', 'Stopped receiving the answer.');
    case 'PLUGIN_AUTH_REQUIRED': return text('插件需要授权，请到“我的连接”完成授权后继续。Q 登录仍然有效。', 'Authorize the plugin under My connections. Your Q session is still valid.');
    case 'PLUGIN_RECONFIRM_REQUIRED': return text('插件内容已变化，请到“我的连接”检查更新。', 'The plugin changed. Review its update under My connections.');
    case 'PLUGIN_TURN_LIMIT': return text('这次处理的步骤较多，请开始新的提问。', 'This request needed several steps. Please start a new question.');
    case 'PLUGIN_RESULT_UNAVAILABLE': return text('结果还在处理中，请稍后查看。', 'The result is still being prepared. Check again shortly.');
    case 'PLUGIN_CONTINUATION_FAILED': return text('结果已保留，暂时未能继续回答。请重试。', 'The result is kept, but the answer could not continue. Please retry.');
    default: return text('暂时无法连接 Q 服务，请检查网络或稍后重试。', 'Unable to reach Q. Check the connection or try again later.');
  }
}

/** The public endpoint reports configuration, not live supplier health or login state. */
export function chatStatusErrorMessage(code: string, text: Translate) {
  switch (code) {
    case 'INSECURE_API_URL': return text('当前应用的服务地址配置有误，请更新应用或联系支持。', 'This app has an invalid service address. Update the app or contact support.');
    case 'INVALID_RESPONSE': return text('无法识别 Q 对话配置，请重试或更新应用。', 'Could not read the Q chat configuration. Retry or update the app.');
    case 'UNAUTHORIZED': return text('无法读取 Q 对话配置，请重试或联系支持。', 'Could not access the Q chat configuration. Retry or contact support.');
    default: return text('暂时无法检查 Q 对话配置，请检查网络后重试。', 'Could not check the Q chat configuration. Check your connection and retry.');
  }
}


/** History failures describe storage state separately from model or network failures. */
export function historyErrorMessage(code: string, text: Translate) {
  switch (code) {
    case 'VALIDATION_ERROR': return text('聊天记录未通过云端校验。请先复制未同步内容，再更新应用或联系支持。', 'Chat history failed server validation. Copy unsynced content before updating the app or contacting support.');
    case 'AI_HISTORY_CONFLICT': case 'AI_HISTORY_REQUEST_REUSED': return text('本机记录与云端版本存在冲突。请先保留本机未保存内容，再选择重载云端版本。', 'Local history conflicts with the cloud version. Keep a copy of unsaved content before choosing Reload cloud version.');
    case 'AI_HISTORY_LIMIT': return text('云端聊天数量已达上限，当前内容尚未保存。请保留当前内容，待容量问题处理后再同步。', 'The cloud conversation limit has been reached. This content is not saved yet. Keep it until the capacity issue is resolved, then sync again.');
    case 'AI_HISTORY_TOO_LARGE': return text('这段聊天超过云端保存大小限制，当前更改尚未保存。请保留当前内容，并在新聊天中继续。', 'This conversation exceeds the cloud storage size limit. Current changes are not saved. Keep the content and continue in a new chat.');
    case 'HISTORY_SAVE_PENDING': return text('上次保存结果尚未确认。请先重试同步以核查原请求，再继续回答。', 'The previous save is not confirmed. Retry sync to check the original request before continuing the answer.');
    case 'UNAUTHORIZED': return text('登录已过期，聊天记录尚未同步。请保留当前未保存内容，再重新登录。', 'Your session expired and history is not synced. Keep unsaved content before signing in again.');
    default: return text('聊天记录加载或保存结果尚未确认。请保留当前内容并重试同步，暂时不要关闭页面。', 'History loading or saving is not confirmed. Keep the current content and retry sync before closing this page.');
  }
}
