import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReducedMotion } from "react-native-reanimated";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Lightbulb,
  Paperclip,
  Plus,
  Search,
  SlidersHorizontal,
  SquarePen,
  Square,
  RotateCcw,
  ChevronRight,
  BookOpen,
  ChartNoAxesCombined,
  ShieldCheck,
  Landmark,
  X,
} from "lucide-react-native";
import {
  Action,
  Choice,
  IconAction,
  Input,
  Page,
  Row,
  Sheet,
  Type,
  useDesign,
  useLayoutDimensions,
} from "./design";
import { Reveal, selectionFeedback } from "./motion";

import type { Conversation } from "./ai-chat/state-model";
import { MODEL_NAMES, toolResultIsAnswered } from "./ai-chat/state-model";
import type { ChatController } from "./ai-chat/use-chat";
import { ChatAuthSheet } from "./ai-chat/auth-sheet";
import { chatErrorMessage, chatStatusErrorMessage, historyErrorMessage } from "./ai-chat/messages";
import { getMascotPresentation, type MascotPresentation } from "./ai-chat/mascot-state";
import { QCompanion } from "./ai-chat/q-companion";
import { ReadableAnswer } from './ai-chat/readable-answer';
import { isAppRecoveryError } from './app-assistant/presentation';
import type { AiModel } from "@xiaoq/shared";
import { ChatProposal } from './plugin-host/chat-proposal';
import { bankIdForPlugin } from './plugin-host/core';
import { BankTransferComposer } from './banking/transfer-composer';
import { openPrivacyPolicy } from './privacy';
import { FinanceTaskSheet } from './finance-agent/panel';
import { FinanceResultCard } from './finance-agent/result-card';
import { FinanceAdSettings } from './finance-ads';
import { APP_MODULES, createAppNavigationAction, type AppNavigationAction } from './app-assistant/core';
import { RecommendationCards } from './recommendations/cards';
import { isRetiredRecommendationId, recommendationError, recommendationTurnKey, recommendationUnderAnswer } from './recommendations/core';
export type { Conversation, ChatMessage } from "./ai-chat/state-model";

export function QGlyph({ size = 48 }: { size?: number }) {
  return <QCompanion size={size} showBadge={false} />;
}
export function ChatPage({ controller, onOpenMembership, onNewChat, onOpenPlugins, onOpenFinancialService, onOpenMarketData, onOpenAppAction, onSelectRecommendation }: {
  controller: ChatController;
  onOpenMembership: () => void;
  onNewChat: () => void;
  onOpenPlugins: () => void;
  onOpenFinancialService: (category: 'insurance' | 'finance') => void;
  onOpenMarketData: () => void;
  onOpenAppAction?: (action: AppNavigationAction) => void;
  onSelectRecommendation?: (recordId: string, candidateId: string, continueExisting?: boolean) => void;
}) {
  const { conversation, draft, setDraft, model, setModel, think, setThink } = controller;
  const { colors, text, phone, locale } = useDesign();
  const free = controller.membership.enabled && !controller.membership.active;
  const displayModel = free ? "deepseek-flash" : model;
  const limitReached = free && (controller.membership.remaining === 0 || controller.messageError === 'FREE_CHAT_LIMIT');
  const [models, setModels] = useState(false);
  const [tools, setTools] = useState(false);
  const [bankForm, setBankForm] = useState(false);
  const [focused, setFocused] = useState(false);
  const [details, setDetails] = useState(false);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const [financialServices, setFinancialServices] = useState(false);
  const [adSettings, setAdSettings] = useState(false);
  const [appFunctions, setAppFunctions] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [availableHeight, setAvailableHeight] = useState(0);
  const { height, fontScale } = useLayoutDimensions();
  const insets = useSafeAreaInsets();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const reduced = useReducedMotion();
  const followEnd = useRef(true);
  useEffect(() => { followEnd.current = true; }, [conversation?.id]);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const hasMessages = !!conversation?.messages.length;
  const localOnly = conversation?.localOnly === true;
  const latestAnswer = conversation?.messages.at(-1);
  const presentation: MascotPresentation = localOnly ? {
    state: latestAnswer?.financeResult ? 'complete' : 'ready', busy: false,
    title: latestAnswer?.financeResult ? { zh: '已在本机完成', en: 'Completed on this device' } : { zh: '本地财务助手', en: 'On-device financial assistant' },
    detail: { zh: '财务记录仅保留本次会话，不上传云端。', en: 'Financial notes stay on this device for this session.' },
  } : getMascotPresentation({
    phase: controller.phase,
    appPhase: controller.appPhase,
    canResumeAppResult: latestAnswer ? controller.canResumeAppResult?.(latestAnswer.id) : false,
    message: latestAnswer,
    authBusy: controller.authBusy,
    historyBusy: controller.historyBusy,
    historyError: controller.historyError,
    statusPhase: controller.statusPhase,
    statusError: controller.statusError,
    messageError: controller.messageError,
    authError: controller.authOpen ? "" : controller.authError,
    hasSession: !!controller.session,
  });
  const statusTitle = text(presentation.title.zh, presentation.title.en);
  const statusDetail = text(presentation.detail.zh, presentation.detail.en);
  const hasNotice = !!(controller.messageError || (!localOnly && (controller.historyError || controller.historyUnavailable
    || (controller.authError && !controller.authOpen)
    || ["error", "unconfigured"].includes(controller.statusPhase))));
  const noticeTitle = localOnly ? text('输入需要调整', 'Check your input') : controller.historyError ? text("记录尚未同步", "History not synced")
    : controller.messageError ? text("发送需要处理", "Send needs attention")
    : controller.authError && !controller.authOpen ? text("登录需要处理", "Sign-in needs attention")
    : controller.statusPhase === "unconfigured" ? text("对话服务未配置", "Chat is not configured")
    : controller.statusPhase === "error" ? text("连接需要检查", "Check connection")
    : text("记录仅保留在本次会话", "History is kept for this session");
  const compactWelcome = keyboardVisible || height < 580 || fontScale > 1.4 || (availableHeight > 0 && availableHeight < 420);
  const dockMaxHeight = availableHeight > 0 ? Math.min(availableHeight, Math.max(96, availableHeight * (compactWelcome && !localOnly ? 0.85 : 0.6))) : undefined;
  const touchSize = process.env.EXPO_OS === "android" ? 48 : 44;
  const animateCompanion = presentation.busy && !details && !models && !tools && !bankForm && !knowledgeOpen && !financialServices && !adSettings && !appFunctions
    && !controller.authOpen && !controller.aiConsentOpen;
  const bankPlugin = bankIdForPlugin(controller.plugin);
  const send = () => {
    if (!draft.trim() || controller.busy || controller.authBusy || controller.historyBusy) return;
    selectionFeedback();
    if (controller.send(draft.trim())) { followEnd.current = true; setDraft(""); }
  };
  const suggestion = (value: string) => {
    setDraft(value);
    input.current?.focus();
  };
  const composer = (
    <View
      style={{ width: "100%", maxWidth: 690, alignSelf: "center", gap: 8 }}
    >
      {(hasMessages || compactWelcome) && !(localOnly && compactWelcome) ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 4, paddingBottom: 4 }}>
          <QCompanion state={presentation.state} size={52} animated={animateCompanion} />
          <View accessible accessibilityLiveRegion="polite" accessibilityRole="text"
            accessibilityLabel={`${statusTitle}. ${statusDetail}`} accessibilityState={{ busy: presentation.busy }} aria-busy={presentation.busy} testID="q-task-status"
            style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Type size={13} weight="600">{statusTitle}</Type>
            {!compactWelcome && <Type size={12} muted>{statusDetail}</Type>}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={text("查看对话状态", "View chat status")}
            onPress={() => setDetails(true)} style={({ pressed }) => ({ minWidth: touchSize, minHeight: touchSize,
              alignItems: "center", justifyContent: "center", opacity: pressed ? 0.5 : 1 })}>
            <ChevronRight size={17} color={colors.muted} />
          </Pressable>
        </View>
      ) : null}
      {controller.plugin && <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', paddingLeft: 12, gap: 4, borderRadius: 16, backgroundColor: colors.soft }}><Type size={13} color={colors.accent}>{controller.plugin.title}</Type><IconAction icon={X} label={text('移除插件', 'Remove plugin')} disabled={controller.busy} onPress={() => controller.selectPlugin(null)} /></View>}
      <View
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: focused ? colors.accent : colors.line,
          borderRadius: 22,
          paddingHorizontal: 16,
          paddingTop: 16,
          paddingBottom: 8,
        }}
      >
        <TextInput
          ref={input}
          accessibilityLabel={text("给小Q发送消息", "Message Q")}
          placeholder={text(
            localOnly ? "继续问本地金融知识…" : controller.financialAi ? "填写市场问题与参考来源…" : "说说你的需求，或问小Q有哪些功能…",
            localOnly ? "Ask a local finance question…" : controller.financialAi ? "Enter a market question and reference sources…" : "Tell Q what you need, or ask what the app can do…",
          )}
          placeholderTextColor={colors.faint}
          value={draft}
          onChangeText={setDraft}
          multiline
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          selectionColor={colors.accent}
          style={{
            minHeight: compactWelcome ? 32 : 48,
            maxHeight: compactWelcome ? 80 : 144,
            fontSize: 16,
            lineHeight: 25,
            color: colors.ink,
            textAlignVertical: "top",
            padding: 0,
            // The composer already provides the visible focus boundary on web.
            ...(process.env.EXPO_OS === "web" ? { outlineWidth: 0, outlineStyle: "solid" } : {}),
          }}
          onKeyPress={(event) => {
            const native = event.nativeEvent as unknown as {
              key: string;
              shiftKey?: boolean;
              isComposing?: boolean;
              keyCode?: number;
            };
            if (
              process.env.EXPO_OS === "web" &&
              native.key === "Enter" &&
              !native.shiftKey &&
              !native.isComposing &&
              native.keyCode !== 229
            ) {
              event.preventDefault();
              send();
            }
          }}
        />
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            marginTop: 8,
            flexWrap: fontScale > 1.4 ? "wrap" : "nowrap",
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
            <IconAction icon={BookOpen} label={text('金融知识', 'Financial knowledge')} onPress={free ? onOpenMembership : () => setKnowledgeOpen(true)} />
            <IconAction
              icon={Plus}
              label={text("添加工具", "Add tools")}
              selected={tools}
              onPress={free ? onOpenMembership : () => setTools(true)}
            />
            {think && !free ? <Lightbulb size={15} color={colors.accent} /> : null}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, minWidth: 0 }}>
            {localOnly ? <Type size={13} muted>{text('本地', 'On-device')}</Type> : <Pressable
              accessibilityRole="button"
              accessibilityLabel={text(
                `选择模型，当前${MODEL_NAMES[displayModel]}`,
                `Choose model, currently ${MODEL_NAMES[displayModel]}`,
              )}
              onPress={() => setModels(true)}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                minHeight: touchSize,
                paddingHorizontal: 4,
                flexShrink: 1,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Type size={13} muted>
                {phone ? displayModel === "deepseek-flash" ? "Flash" : "Pro" : MODEL_NAMES[displayModel]}
              </Type>
              <ChevronDown size={12} color={colors.muted} />
            </Pressable>}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={controller.busy ? text("停止回答", "Stop answer") : text("发送消息", "Send message")}
              accessibilityState={{ disabled: !controller.busy && (limitReached || !draft.trim() || controller.authBusy || controller.historyBusy) }}
              disabled={!controller.busy && (limitReached || !draft.trim() || controller.authBusy || controller.historyBusy)}
              onPress={controller.busy ? controller.stop : send}
              style={({ pressed }) => ({
                width: touchSize,
                height: touchSize,
                borderRadius: 16,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: controller.busy || (!limitReached && draft.trim()) ? colors.accent : colors.soft,
                transform: [{ scale: pressed ? 0.94 : 1 }],
              })}
            >
              {controller.busy ? <Square size={17} fill={colors.onAccent} color={colors.onAccent} /> : <ArrowUp
                size={21}
                strokeWidth={1.8}
                color={!limitReached && draft.trim() ? colors.onAccent : colors.faint}
              />}
            </Pressable>
          </View>
        </View>
      </View>
      {hasNotice ? (
        <Pressable accessibilityRole="button" accessibilityLabel={text(`${noticeTitle}，查看详情`, `${noticeTitle}, view details`)}
          onPress={() => setDetails(true)} testID="chat-notice"
          style={({ pressed }) => ({ minHeight: touchSize, flexDirection: "row", alignItems: "center", justifyContent: "center",
            gap: 6, paddingHorizontal: 8, opacity: pressed ? 0.6 : 1 })}>
          <View accessibilityLiveRegion="polite" style={{ flexShrink: 1 }}><Type size={12} muted>{noticeTitle}</Type></View>
          <ChevronRight size={14} color={colors.muted} />
        </Pressable>
      ) : null}
      {localOnly ? <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <Type size={12} muted>{compactWelcome ? text('本次本地会话', 'Local · this session') : text('本次会话 · 登录、切号或刷新后清除', 'This session · cleared on sign-in, account change or reload')}</Type>
        <Action kind="ghost" label={compactWelcome ? text('市场研究', 'Market research') : text('新建 AI 市场研究', 'New AI market research')} onPress={() => { controller.newFinancialAi(); input.current?.focus(); }} />
      </View> : controller.financialAi ? <Type size={12} muted>{text('结合来源研究市场，核对时间与延迟。仅分享你在此填写的内容，不带入本地财务记录。', 'Research markets with sources, timestamps and delays. Local financial notes are not included; share only what you enter here.')}</Type> : null}
      {!controller.session && !localOnly ? <View style={{ alignItems: "center" }}>
        <Action kind="ghost" label={text("AI 问答与插件需登录，金融知识可直接阅读", "Sign in for AI and plugins; financial knowledge is available")} onPress={controller.openAuth} disabled={controller.authBusy} />
      </View> : null}
    </View>
  );
  const welcome = (
    <View style={{ alignItems: "center", gap: 16 }}>
      <QCompanion state={presentation.state} size={phone ? 152 : 176} animated={animateCompanion} showBadge={presentation.state !== "ready"} />
      <View style={{ alignItems: "center", gap: 10, maxWidth: 420 }}>
        <Type size={phone ? 25 : 32} weight="500" header style={{ textAlign: "center", letterSpacing: -0.5 }}>
          {text("想做什么，问问小Q", "What would you like to do?")}
        </Type>
        <View accessibilityLiveRegion="polite" testID="q-welcome-status">
          <Type size={14} muted style={{ textAlign: "center", lineHeight: 22 }}>
            {text('了解保障、查询市场，找到小Q里的合适功能。', 'Explore insurance, research markets and find the right features in Q.')}
          </Type>
        </View>
      </View>
    </View>
  );
  const prompts = (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "center",
        gap: phone ? 8 : 16,
        flexWrap: "wrap",
      }}
    >
      {[
        { label: text('金融知识', 'Financial knowledge'), icon: BookOpen },
      ].map((item) => (
        <Pressable
          key={item.label}
          accessibilityRole="button"
          accessibilityLabel={item.label}
          onPress={() => setKnowledgeOpen(true)}
          style={({ pressed }) => ({
            minHeight: touchSize,
            paddingHorizontal: 14,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            borderRadius: 12,
            backgroundColor: pressed ? colors.accentBg : colors.soft,
          })}
        >
          <item.icon size={15} color={colors.muted} aria-hidden />
          <Type size={13} muted>
            {item.label}
          </Type>
        </Pressable>
      ))}
    </View>
  );
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={
        process.env.EXPO_OS === "ios"
          ? "padding"
          : process.env.EXPO_OS === "android"
            ? "height"
            : undefined
      }
      keyboardVerticalOffset={
        process.env.EXPO_OS === "ios" || process.env.EXPO_OS === "android"
          ? insets.top + (phone ? 60 : 70)
          : 0
      }
    >
      <View style={{ flex: 1, minHeight: 0 }} onLayout={event => setAvailableHeight(event.nativeEvent.layout.height)}>
      {hasMessages ? (
          <ScrollView
            ref={scroll}
            style={{ flex: 1 }}
            onScroll={event => { const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent; followEnd.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 90; }}
            scrollEventThrottle={100}
            onContentSizeChange={() => { if (followEnd.current) scroll.current?.scrollToEnd({ animated: !reduced && !controller.busy }); }}
            keyboardShouldPersistTaps="handled"
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={{
              maxWidth: 740,
              width: "100%",
              alignSelf: "center",
              paddingHorizontal: phone ? 24 : 28,
              paddingTop: 24,
              paddingBottom: 30,
              gap: 28,
            }}
          >
            {controller.pendingRecommendation && (controller.pendingRecommendation.sourceConversationId === conversation?.id || controller.pendingRecommendation.targetConversationId === conversation?.id) ? <View testID="recommendation-continuation" style={{ backgroundColor: colors.soft, borderRadius: 18, padding: 16, gap: 8 }}>
              <Type size={13} muted>{isRetiredRecommendationId(controller.pendingRecommendation.candidateId) ? text('此推荐指向已下线的功能。原对话仍可查看。', 'This recommendation points to a retired feature. Your conversation is still available.') : controller.pendingRecommendation.targetConversationId === conversation?.id ? text('从原对话继续', 'Continued from your chat') : controller.pendingRecommendation.targetConversationId ? text('这次需求已转入专属对话。', 'This request has its own conversation.') : text('原问题已保留，完成连接或授权后可继续。', 'Your request is saved. Continue after connecting or authorizing.')}</Type>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {controller.pendingRecommendation.targetConversationId === conversation?.id ? <Action kind="ghost" label={text('返回原对话', 'Back to original chat')} disabled={controller.busy || Boolean(controller.recommendationBusy)} onPress={controller.openRecommendationSource} style={{ minHeight: 48 }} /> : null}
                {onSelectRecommendation && !isRetiredRecommendationId(controller.pendingRecommendation.candidateId) && (controller.pendingRecommendation.sourceConversationId === conversation?.id || controller.canContinueRecommendation) ? <Action label={controller.pendingRecommendation.sourceConversationId === conversation?.id && controller.pendingRecommendation.targetConversationId ? text('打开专属对话', 'Open dedicated chat') : text('继续原问题', 'Continue original request')} disabled={controller.busy || controller.historyBusy || Boolean(controller.recommendationBusy)} onPress={() => { const pending = controller.pendingRecommendation!; onSelectRecommendation(pending.recordId, pending.candidateId, pending.sourceConversationId !== conversation?.id || !pending.targetConversationId); }} style={{ minHeight: 48 }} /> : null}
              </View>
              {controller.recommendationError?.recordId === controller.pendingRecommendation.recordId ? <Type size={13} color={colors.danger}>{recommendationError(controller.recommendationError.code, text)}</Type> : null}
            </View> : null}
            {conversation!.messages.map((message) => toolResultIsAnswered(conversation!, message.id) && message.toolProposalId && controller.session && conversation?.plugin
              ? <ChatProposal key={`${controller.session.token}:${message.toolProposalId}`} id={message.toolProposalId} token={controller.session.token} connectionId={conversation.plugin.id} mediaOnly /> : (
              <Reveal
                key={message.id}
                style={{
                  alignSelf: message.role === "user" ? "flex-end" : "stretch",
                  maxWidth: message.role === "user" ? "88%" : "100%",
                  backgroundColor:
                    message.role === "user" ? colors.soft : "transparent",
                  padding: message.role === "user" ? 16 : 0,
                  borderRadius: 18,
                  gap: 12,
                }}
              >
                {message.role === "assistant" ? (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <QCompanion size={30} showBadge={false} state={message.id === latestAnswer?.id ? presentation.state : getMascotPresentation({ phase: "idle", message }).state} />
                    <Type size={13} weight="500">
                      {message.localFinance ? text('小Q · 本地财务助手', 'Q · On-device finance') : message.bankCommand ? text("小Q · 银行插件", "Q · Bank plugin") : text("小Q", "Q")}
                    </Type>
                  </View>
                ) : null}
                {message.content ? message.role === 'assistant' ? <ReadableAnswer content={message.content} sources={controller.appSources?.[message.id]} /> : <Type selectable size={16} style={{ lineHeight: 28 }}>{message.content}</Type> : null}
                {onOpenAppAction && controller.appActions?.[message.id]?.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {controller.appActions[message.id].map((action, index) => <Action key={`${action.module}:${index}`} kind="secondary" label={action.label} disabled={controller.busy || controller.historyBusy} onPress={() => onOpenAppAction(action)} />)}
                </View> : null}
                {onSelectRecommendation && (() => {
                  const record = recommendationUnderAnswer(conversation!, message.id, controller.recommendations ?? {});
                  return record ? <RecommendationCards record={record} actions={controller.appActions?.[message.id]} coveredModules={controller.recommendationCoverage?.[recommendationTurnKey(record.conversation_id, record.source_message_id)]} busyId={controller.recommendationBusy?.recordId === record.id ? controller.recommendationBusy.candidateId : null}
                    disabled={controller.busy || controller.historyBusy || controller.authBusy || Boolean(controller.recommendationBusy)} error={controller.recommendationError?.recordId === record.id ? controller.recommendationError.code : ''}
                    onSelect={candidate => onSelectRecommendation(record.id, candidate.id)} /> : null;
                })()}
                {localOnly && message.financeResult ? <FinanceResultCard result={message.financeResult} /> : null}
                {message.toolProposalId && controller.session && conversation?.plugin && <ChatProposal key={`${controller.session.token}:${message.toolProposalId}`} id={message.toolProposalId} token={controller.session.token} connectionId={conversation.plugin.id} disabled={controller.busy || controller.historyBusy || !!controller.historyError} onContinue={message.id === conversation.messages.at(-1)?.id && !controller.busy ? () => { void controller.resumeTool(message.id, message.toolProposalId!); } : undefined} />}
                {message.id === conversation?.messages.at(-1)?.id && message.id === controller.toolResumeTarget?.messageId && message.toolProposalId
                  ? <Action kind="ghost" label={text('继续回答', 'Continue answer')} disabled={controller.busy || controller.historyBusy || !!controller.historyError} onPress={() => { void controller.resumeTool(message.id, message.toolProposalId!); }} style={{ alignSelf: 'flex-start' }} /> : null}
                {message.status === "cancelled" ? <Type size={13} muted>{message.errorCode === "INTERRUPTED" ? text("上次回答已中断，已收到的内容保留。", "The previous answer was interrupted. Received text is preserved.") : text("已停止接收，已收到的内容保留。", "Stopped receiving. The text received so far is preserved.")}</Type> : null}
                {message.status === "error" ? <Type selectable size={13} color={colors.danger}>{chatErrorMessage(message.errorCode ?? "AI_UPSTREAM_ERROR", text, controller.canResumeAppResult?.(message.id) === true)}</Type> : null}
                {message.status === "incomplete" ? <Type size={13} muted>{message.finishReason === "length"
                  ? text("回答达到本次长度上限，内容未完整结束。", "The answer reached this request’s length limit and is incomplete.")
                  : text("供应商未完整返回本次回答。", "The provider did not complete this answer.")}</Type> : null}
                {message.role === "assistant" && message.id === conversation?.messages.at(-1)?.id && ["error", "incomplete", "cancelled"].includes(message.status)
                  ? <Action kind="ghost" icon={RotateCcw} label={controller.canResumeAppResult?.(message.id) ? text('继续分析', 'Continue analysis') : isAppRecoveryError(message.errorCode) ? text('重新整理原问题', 'Prepare original question') : text("重试回答", "Retry answer")} onPress={() => { if (controller.canResumeAppResult?.(message.id)) void controller.resumeAppResult(message.id); else controller.retry(); }} disabled={controller.busy || controller.authBusy || controller.historyBusy || Boolean(controller.historyError)} style={{ alignSelf: "flex-start" }} /> : null}
              </Reveal>
            ))}
            {controller.recommendationCursor || controller.recommendationHistoryError ? <Action kind="ghost" label={controller.recommendationHistoryError ? text('重试同步推荐', 'Retry loading recommendations') : text('显示更早的推荐', 'Earlier recommendations')}
              disabled={controller.busy || controller.historyBusy || Boolean(controller.recommendationBusy)} onPress={() => { void controller.loadRecommendations(!controller.recommendationHistoryError); }} style={{ alignSelf: 'flex-start', minHeight: 48 }} /> : null}
          </ScrollView>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "center",
            paddingHorizontal: phone ? 24 : 40,
            paddingVertical: compactWelcome ? 8 : 32,
          }}
        >
          {!compactWelcome ? <View style={{ width: "100%", maxWidth: 660, alignSelf: "center", gap: 28 }}>
            {welcome}
            {!draft.trim() ? prompts : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
              <Action kind="ghost" label={text('金融数据', 'Financial data')} onPress={onOpenMarketData} />
              <Action kind="ghost" label={text('小Q能帮什么', 'What can Q do?')} onPress={free ? onOpenMembership : () => setAppFunctions(true)} />
              <Action kind="ghost" label={text('金融服务', 'Financial services')} onPress={free ? onOpenMembership : () => setFinancialServices(true)} />
            </View>
          </View> : null}
        </ScrollView>
      )}
      <ScrollView testID="chat-composer-dock" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets={false}
        style={{ flexGrow: 0, flexShrink: 1, maxHeight: dockMaxHeight }}
        contentContainerStyle={{ paddingHorizontal: phone ? 16 : 36, paddingTop: compactWelcome ? 4 : 12, paddingBottom: phone ? 8 : 24 }}>
        {free && controller.session && (controller.membership.remaining !== null || limitReached) ? (
          <View style={{ gap: 6, paddingHorizontal: 2, paddingBottom: 8 }}>
            <Type size={12} muted>{limitReached ? text('本聊天的免费额度已用完', 'This chat has reached its free limit')
              : text(`本聊天还可发 ${controller.membership.remaining} 句`, `${controller.membership.remaining} free messages left in this chat`)}</Type>
            {limitReached ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Action kind="secondary" label={text('新建聊天', 'New chat')} onPress={onNewChat} />
              <Action label={text('开通会员', 'Open membership')} onPress={onOpenMembership} />
            </View> : null}
          </View>
        ) : null}
        {composer}
      </ScrollView>
      <FinanceTaskSheet key={`${controller.session?.user.id ?? 'guest'}:${controller.privacyEpoch}`} visible={knowledgeOpen} knowledgeOnly initialTask="knowledge" onClose={() => setKnowledgeOpen(false)} onSubmit={controller.addLocalFinance} />
      <FinanceAdSettings visible={adSettings} onClose={() => setAdSettings(false)} />
      <Sheet visible={appFunctions} title={text('小Q里的功能', 'Features in Q')} onClose={() => setAppFunctions(false)}>
        <Type muted>{text('选择功能查看。保险和金融数据支持公开资料查询；涉及账号、授权或费用的操作会在相应页面核对。', 'Choose a feature. Insurance and financial data support public research; account access, authorization and costs are checked in the relevant page.')}</Type>
        {controller.status?.app_tools_version !== 1 ? <Type size={13} muted>{text('当前服务尚未启用对话内应用查询，可先打开对应页面使用。', 'In-chat app queries are not enabled on the current service. Open the relevant page to use its features.')}</Type> : think ? <Type size={13} muted>{text('对话内应用查询使用标准模式；深度思考模式仍可解释资料。', 'In-chat app queries use standard mode; thinking mode can still explain supplied material.')}</Type> : null}
        {APP_MODULES.map(module => <View key={module.id} style={{ gap: 8, paddingVertical: 12 }}>
          <Type weight="600">{text(module.title[0], module.title[1])}</Type>
          <Type size={14}>{text(module.summary[0], module.summary[1])}</Type>
          <Type size={12} muted>{text(module.limits[0], module.limits[1])}</Type>
          {onOpenAppAction ? <Action kind="secondary" label={text(`打开${module.title[0]}`, `Open ${module.title[1]}`)} disabled={controller.busy || controller.historyBusy} onPress={() => { setAppFunctions(false); onOpenAppAction(createAppNavigationAction(module.id, locale)); }} /> : null}
        </View>)}
      </Sheet>
      <Sheet visible={financialServices} title={text('金融服务', 'Financial services')} onClose={() => setFinancialServices(false)}>
        <Type muted>{text('浏览公开资料与独立的广告位演示。小Q不受理金融申请或付款。', 'Browse public information and separate demo ad placements. Q does not process financial applications or payments.')}</Type>
        {([
          { id: 'insurance', zh: '保险', en: 'Insurance', icon: ShieldCheck },
          { id: 'finance', zh: '理财', en: 'Investments', icon: Landmark },
        ] as const).map(item => <Row key={item.id} title={text(item.zh, item.en)} icon={item.icon} onPress={() => { setFinancialServices(false); onOpenFinancialService(item.id); }} />)}
        <Action kind="ghost" label={text('广告展示设置', 'Ad display settings')} onPress={() => { setFinancialServices(false); setAdSettings(true); }} />
      </Sheet>
      <Sheet visible={details} title={text("对话状态", "Chat status")} onClose={() => setDetails(false)}>
        {localOnly ? <View style={{ gap: 14 }}>
          <Type weight="600">{text('这是一段本地财务任务', 'This is an on-device financial task')}</Type>
          {controller.messageError ? <Type selectable color={colors.danger}>{chatErrorMessage(controller.messageError, text)}</Type> : null}
          <Type muted>{text('输入、计算结果与通用知识只保留本次会话，不保存到云端历史、不发送给模型。登录、切换账号或刷新会清除这些记录。状态检查等应用功能仍可能联网。', 'Input, calculations and general knowledge stay in memory for this session, outside cloud history and AI requests. Sign-in, account changes or reload clear them. Other app features, including status checks, may still use the network.')}</Type>
          <Action label={text('阅读金融知识', 'Read financial knowledge')} onPress={() => { setDetails(false); setKnowledgeOpen(true); }} />
        </View> : <>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <QCompanion state={presentation.state} size={64} />
          <View style={{ flex: 1, gap: 4 }}><Type weight="600">{statusTitle}</Type><Type muted size={13}>{statusDetail}</Type></View>
        </View>
        {latestAnswer?.status === "error" ? <Type selectable color={colors.danger}>{chatErrorMessage(latestAnswer.errorCode ?? "AI_UPSTREAM_ERROR", text)}</Type> : null}
        {controller.messageError ? <Type selectable color={colors.danger}>{chatErrorMessage(controller.messageError, text)}</Type> : null}
        {controller.authError && !controller.authOpen ? <>
          <Type selectable color={colors.danger}>{chatErrorMessage(controller.authError, text)}</Type>
          <Action kind="ghost" label={text("重新检查登录", "Check sign-in again")} disabled={controller.authBusy} onPress={() => { void controller.restore(); }} />
        </> : null}
        {controller.statusPhase !== "ready" ? <View style={{ gap: 8 }}>
          <Type muted size={13}>{controller.statusBusy ? text("正在检查对话配置…", "Checking chat configuration…")
            : controller.statusPhase === "unconfigured" ? text("Q 对话服务尚未配置。", "Q chat has not been configured.")
            : chatStatusErrorMessage(controller.statusError, text)}</Type>
          {controller.statusPhase === "error" && controller.status?.configured ? <Type muted size={13}>{text("上次配置检查通过，仍可尝试发送。", "The last configuration check passed. You can still try sending.")}</Type> : null}
          <Action kind="ghost" label={text("重新检查连接", "Check connection again")} disabled={controller.statusBusy} onPress={controller.reconnect} />
        </View> : null}
        {controller.historyBusy ? <Type muted size={13}>{text("正在同步聊天记录…", "Syncing chat history…")}</Type> : null}
        {controller.historyUnavailable ? <Type muted size={13}>{text("当前服务器暂不支持云端历史，对话仅保留在本次会话。", "This server does not support cloud history yet. Chats are kept for this session only.")}</Type> : null}
        {controller.historyError ? <View style={{ gap: 12 }}>
          <Type selectable color={colors.danger}>{historyErrorMessage(controller.historyError, text)}</Type>
          <Action kind="ghost" label={text("重试同步", "Retry sync")} disabled={controller.historyBusy} onPress={() => { void controller.retryHistory(); }} />
          <Type muted size={13}>{text("如果发生版本冲突，可以重载云端记录；这会替换本机尚未保存的内容。", "For a version conflict, you can reload cloud history. This replaces unsaved changes on this device.")}</Type>
          <Action kind="ghost" label={text("重载云端版本（替换未保存内容）", "Reload cloud version (replace unsaved changes)")} disabled={controller.busy || controller.historyBusy} onPress={controller.reloadCloud} />
        </View> : null}
        </>}
      </Sheet>
      {bankForm && bankPlugin ? <BankTransferComposer bankId={bankPlugin} onClose={() => setBankForm(false)} onDraft={suggestion} /> : null}
      <Sheet
        visible={models}
        title={text("选择模型", "Choose model")}
        onClose={() => setModels(false)}
      >
        {(["deepseek-flash", "deepseek-v4-pro"] as AiModel[]).map((item, index) => (
          <Row key={item} title={MODEL_NAMES[item]} subtitle={index === 0 ? text("日常问答，优先速度", "Everyday questions, faster responses") : free ? text("会员功能", "Membership feature") : text("更复杂的任务与分析", "More complex tasks and analysis")}
            right={displayModel === item ? <Check size={18} color={colors.accent} /> : undefined}
            onPress={controller.busy ? undefined : () => {
              selectionFeedback(); setModels(false);
              if (free && item === 'deepseek-v4-pro') onOpenMembership();
              else setModel(item);
            }} last={index === 1} />
        ))}
        {controller.busy ? <Type size={13} muted>{text("先停止当前回答，再切换模型。", "Stop the current answer before switching models.")}</Type> : null}
      </Sheet>
      <Sheet
        visible={tools}
        title={text("对话工具", "Chat tools")}
        onClose={() => setTools(false)}
      >
        <Row title={text('小Q里的功能', 'Features in Q')} subtitle={text('了解各模块能做什么，并直接打开', 'Learn what each module does and open it')} onPress={() => { setTools(false); setAppFunctions(true); }} />
        <Row icon={BookOpen} title={text('金融知识', 'Financial knowledge')} subtitle={text('本机阅读，附参考来源', 'Read on this device with references')} onPress={() => { setTools(false); setKnowledgeOpen(true); }} />
        <Row icon={ChartNoAxesCombined} title={text('金融数据', 'Financial data')} subtitle={text('公开来源、发布时间与数据延迟', 'Public sources, publication times and data delays')} onPress={() => { setTools(false); onOpenMarketData(); }} />
        <Row icon={Landmark} title={text('金融服务', 'Financial services')} onPress={() => { setTools(false); setFinancialServices(true); }} />
        <Row icon={BookOpen} title={text('新建 AI 市场研究', 'New AI market research')} subtitle={text('基于来源分析，不带入本地财务记录', 'Analyze sources without local financial notes')} onPress={() => { setTools(false); controller.newFinancialAi(); }} />
        <Row title={text('广告展示设置', 'Ad display settings')} onPress={() => { setTools(false); setAdSettings(true); }} />
        {bankPlugin ? <Row title={text('填写转账', 'Fill a transfer')} onPress={() => { setTools(false); setBankForm(true); }} /> : null}
        <Row
          icon={Paperclip}
          title={text("添加文件", "Attach a file")}
          subtitle={text("当前仅支持文字，附件尚未接入", "Text only for now; attachments are not connected")}

        />
        <Row
          icon={SlidersHorizontal}
          title={text("选择插件", "Choose a plugin")}
          onPress={() => {
            setTools(false);
            onOpenPlugins();
          }}
          last
        />
        <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
          <Choice
            label={text("深度思考", "Deep thinking")}
            selected={think}
            disabled={controller.busy || !!controller.plugin}
            onPress={() => { if (!controller.busy && !controller.plugin) setThink(!think); }}
          />

        </View>
        <Type size={13} muted>{text("当前 Q 尚未接入联网搜索。深度思考可能需要更长时间。", "Web search is not connected in Q yet. Thinking mode may take longer.")}</Type>
      </Sheet>
      {controller.authOpen ? <ChatAuthSheet controller={controller} /> : null}
      <Sheet visible={controller.aiConsentOpen} title={text('使用 DeepSeek 对话', 'Chat with DeepSeek')} onClose={controller.cancelAiSharing}>
        <Type>{text(
          '为了生成回答，小Q会将你发送的文字和本次对话所需的上下文，通过小Q服务器交给第三方 DeepSeek 处理。启用服务推荐时，还会提供候选服务的用途与连接状态，不包含凭据或插件私有结果。使用插件续答时，会发送所选插件的工具说明、参数及相关文字结果。',
          'To generate a reply, Q sends your text and relevant conversation context through its server to the third-party provider DeepSeek. When service recommendations are enabled, candidate purposes and connection readiness are also shared, without credentials or private plugin results. Plugin conversations share the selected tool descriptions, arguments, and relevant text results.',
        )}</Type>
        <Type muted size={13}>{text(
          '同意仅对本次登录会话有效。你可以在设置中撤回，停止当前响应；已经发送给服务方的内容无法撤回。不必同意也能使用账号和好友功能。',
          'Permission lasts for this signed-in session. Revoke it in Settings to stop the current response; data already sent cannot be recalled. Account and friend features remain available without AI sharing permission.',
        )}</Type>
        <Action kind="ghost" label={text('阅读隐私政策', 'Read the privacy policy')} onPress={() => { void openPrivacyPolicy(); }} />
        <Action label={text('同意并发送', 'Agree and send')} onPress={controller.confirmAiSharing} />
        <Action kind="ghost" label={text('暂不使用 AI 对话', 'Not now')} onPress={controller.cancelAiSharing} />
      </Sheet>
      </View>
    </KeyboardAvoidingView>
  );
}
export function HistoryPage({
  items,
  onOpen,
  onNew,
  controller,
}: {
  controller: ChatController;
  items: Conversation[];
  onOpen: (id: string) => void;
  onNew: () => void;
}) {
  const { text, colors } = useDesign();
  const [query, setQuery] = useState("");
  const filtered = items.filter((item) =>
    item.title.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <Page
      title={text("历史记录", "History")}
      action={
        <Action
          label={text("新聊天", "New chat")}
          icon={Plus}
          onPress={onNew}
        />
      }
    >
      {controller.historyUnavailable ? <Type size={13} muted>{text("当前仅显示本次会话的记录。云端历史需要后端升级。", "Only this session’s chats are shown. Cloud history requires a server update.")}</Type> : null}
      {controller.historyError ? <><Type color={colors.danger}>{historyErrorMessage(controller.historyError, text)}</Type><Action kind="ghost" label={text("重试同步", "Retry sync")} onPress={() => { void controller.retryHistory(); }} /></> : null}
      <Action kind="ghost" label={controller.historyBusy ? text("正在加载…", "Loading…") : text("刷新历史", "Refresh history")} disabled={controller.historyBusy} onPress={() => { void controller.loadHistory(); }} />
      <Input
        label={text("搜索对话", "Search conversations")}
        placeholder={text("搜索关键词", "Search a thought")}
        value={query}
        onChangeText={setQuery}
      />
      <View>
        {filtered.map((item, index) => (
          <Row
            key={item.id}
            icon={SquarePen}
            title={item.title}
            subtitle={item.localOnly ? text('本地财务任务 · 本次会话', 'Local finance · this session') : text(
              item.messages.length ? `${item.messages.length} 条消息` : "点击加载记录",
              item.messages.length ? `${item.messages.length} messages` : "Open to load messages",
            )}
            onPress={() => onOpen(item.id)}
            last={index === filtered.length - 1}
          />
        ))}
        {!filtered.length ? (
          <View style={{ paddingVertical: 56, alignItems: "center", gap: 12 }}>
            <Search size={26} color={colors.faint} />
            <Type muted>
              {query
                ? text("没有找到这段对话", "No conversations found")
                : text(
                    "你的对话会出现在这里",
                    "Your conversations will appear here",
                  )}
            </Type>
            <Action
              kind="ghost"
              label={text("开始聊天", "Start a chat")}
              onPress={onNew}
            />
          </View>
        ) : null}
      </View>
      {controller.historyCursor ? <Action kind="ghost" label={text("加载更多历史", "Load more history")} disabled={controller.historyBusy} onPress={() => { void controller.loadHistory(true); }} /> : null}
    </Page>
  );
}
