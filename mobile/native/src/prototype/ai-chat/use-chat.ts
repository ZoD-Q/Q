import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { fetch as expoFetch } from 'expo/fetch';
import { randomUUID } from 'expo-crypto';
import type { AiModel, AuthResponse } from '@xiaoq/shared';
import { API_URL } from '../../services/api';
import { readSessionSnapshot, getSessionRevision, invalidateToken, removeToken, writeToken, subscribeSession } from '../../services/session-store';
import { decodeAuth, decodeUser, workbenchRequest, WorkbenchError } from '../api-workbench/core';
import { ChatError, decodeAiStatus, streamChat, fitChatRequestHistory, type AppToolContext } from './stream';
import { CAPABILITY_GUIDANCE, isRetiredModuleId, validateAppCommand, type AppCommand, type AppNavigationAction, type AppResultSource } from '../app-assistant/core';
import { executeAppCommand, appResultContext } from '../app-assistant/executor';
import { isAppRecoveryError, mergeAppActions, mergeAppSources, splitSourceReferences, withSourceReferences } from '../app-assistant/presentation';
import { clearCompanyResults } from '../company-research/handoff';
import { buildContext, finishStatus, prepareRetry, type ChatMessage, type Conversation, type ChatPlugin } from './state-model';
import { chatPluginSnapshot, createHistoryWriter, decodeHistory, decodeHistoryPage, restoreHistory } from './history';
import { createAiConsentGate, hasAiConsent, revokeAiConsent, subscribeAiConsent } from './consent';
import { createAiStatusMonitor, initialAiStatus } from './status-monitor';
import { bankIdForPlugin, bankTransferArguments, decodeInvocation, decodePluginConnection, type JsonObject } from '../plugin-host/core';
import { parseBankIntent } from '../banking/intent';
import { getBank } from '../banking/catalog';
import { decodeBankWallet } from '../banking/client';
import { appendLocalFinanceTurn, financialAiTitle, isFinancialAiConversation, localFinanceHelp, type LocalFinanceTurn } from '../finance-agent/conversation';
import { FINANCIAL_AI_GUIDANCE, respondToFinanceText } from '../finance-agent/intent';
import { canContinueRecommendation, completedRecommendationModule, decodeRecommendation, decodeRecommendationPage, decodeSelection, isRetiredRecommendationId, mergeRecommendations, recommendationTurnKey, type PendingRecommendation, type Recommendation, type RecommendationMap, type RecommendationSelection } from '../recommendations/core';
import { readPendingRecommendation, savePendingRecommendation } from '../recommendations/pending';
import { decodeMembershipStatus, type MembershipStatus } from '../membership/core';

type ActiveRequest = { id: string; conversationId: string; assistantId: string; controller: AbortController; generation: number; automaticInvocationId?: string; appToolAttempted?: boolean; appPhase?: 'reading' | 'analyzing'; timedOut?: boolean };
type ConsentRequest = { conversation: Conversation; messages: ChatMessage[]; invocationIds: string[]; clearDraft: boolean; appResume?: AppResume; recommendationHandoff?: boolean };
type AppResume = { messageId: string; token: string; conversationId: string; messages: ChatMessage[]; context: AppToolContext[]; text: string; actions: AppNavigationAction[]; sources: AppResultSource[] };
const guidanceFor = (prompt: string) => {
  const full = `${FINANCIAL_AI_GUIDANCE}\n\n${CAPABILITY_GUIDANCE}`;
  return Array.from(`${full}\n\n${prompt}`).length <= 12000 ? full : FINANCIAL_AI_GUIDANCE;
};
type ToolResumeTarget = { conversationId: string; messageId: string; invocationId: string };
const errorCode = (error: unknown) => error instanceof ChatError || error instanceof WorkbenchError ? error.code
  : error instanceof Error && ['EMPTY_MESSAGE', 'MESSAGE_TOO_LONG', 'FINANCE_MESSAGE_TOO_LONG', 'LOCAL_FINANCE_PRIVATE'].includes(error.message) ? error.message : 'REQUEST_FAILED';

export function useChat(visible: boolean, locale: 'zh' | 'en' = 'zh', recommendationsVisible = visible, appVisible = visible) {
  const [session, setSession] = useState<AuthResponse | null>(null);
  const sessionRef = useRef<AuthResponse | null>(null);
  const [statusSnapshot, setStatusSnapshot] = useState(initialAiStatus);
  const [statusMonitor] = useState(() => createAiStatusMonitor({
    load: signal => workbenchRequest({ baseUrl: API_URL, path: '/v1/ai/status', decode: decodeAiStatus, signal, transport: expoFetch, timeoutMs: 8000 }),
    onChange: setStatusSnapshot,
  }));
  const { status, error: statusError, phase: statusPhase } = statusSnapshot;
  const statusBusy = statusPhase === 'checking';
  const [authBusy, setAuthBusy] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authError, setAuthError] = useState('');
  const [aiConsentOpen, setAiConsentOpen] = useState(false);
  const [consentGate] = useState(() => createAiConsentGate<ConsentRequest>());
  const [messageError, setMessageError] = useState('');
  const [appActions, setAppActions] = useState<Record<string, AppNavigationAction[]>>({});
  const [appSources, setAppSources] = useState<Record<string, AppResultSource[]>>({});
  const [appResumeIds, setAppResumeIds] = useState<string[]>([]);
  const appContinuations = useRef(new Map<string, AppResume>());
  const [toolResumeTarget, setToolResumeTarget] = useState<ToolResumeTarget | null>(null);
  const [historyError, setHistoryError] = useState('');
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyUnavailable, setHistoryUnavailable] = useState(false);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const hydrated = useRef(new Set<string>());
  const historyOwner = useRef('');
  const historyReady = useRef(false);
  const historyCapabilities = useRef(new Map<string, 'cloud' | 'session'>());
  const writers = useRef(new Map<string, ReturnType<typeof createHistoryWriter>>());
  const historyEpoch = useRef(0);
  const historyAction = useRef(false);
  const [items, setItems] = useState<Conversation[]>([]);
  const list = useRef<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const [memberSnapshot, setMemberSnapshot] = useState<{ token: string; conversationId: string | null; value: MembershipStatus } | null>(null);
  const [memberRevision, setMemberRevision] = useState(0);
  const [memberError, setMemberError] = useState(false);
  const memberEnabled = status?.membership_enabled === true;
  const memberToken = session?.token;
  const sameAccount = memberSnapshot?.token === memberToken ? memberSnapshot : null;
  const memberStatus = memberEnabled ? sameAccount?.value ?? null : null;
  const memberActive = memberStatus?.active === true
    && Boolean(memberStatus.expires_at && Date.parse(memberStatus.expires_at) > Date.now());
  const freeMember = memberEnabled && !memberActive;
  const remainingFree = sameAccount?.conversationId === activeId
    ? memberStatus?.remaining_free_turns ?? null
    : activeId === null ? memberStatus?.free_turn_limit ?? null : null;
  const refreshMembership = () => setMemberRevision(revision => revision + 1);
  useEffect(() => {
    if (!memberEnabled || !memberToken) return;
    const controller = new AbortController();
    const path = activeId ? `/v1/membership?conversation_id=${encodeURIComponent(activeId)}` : '/v1/membership';
    let timer: ReturnType<typeof setTimeout> | undefined;
    let orderPending = false;
    const pollingDeadline = Date.now() + 2 * 60 * 1000;
    const poll = async () => {
      try {
        const value = await workbenchRequest({ baseUrl: API_URL, path, token: memberToken,
          decode: decodeMembershipStatus, signal: controller.signal, transport: expoFetch });
        if (controller.signal.aborted || sessionRef.current?.token !== memberToken) return;
        orderPending = value.pending_order !== null;
        setMemberError(false);
        setMemberSnapshot({ token: memberToken, conversationId: activeId, value });
        if (!orderPending && value.active && value.expires_at) {
          const untilExpiry = Date.parse(value.expires_at) - Date.now();
          timer = setTimeout(() => void poll(), Math.min(Math.max(untilExpiry, 1000), 2147483647));
        }
      } catch {
        if (!controller.signal.aborted && sessionRef.current?.token === memberToken) setMemberError(true);
      }
      if (!controller.signal.aborted && orderPending && Date.now() < pollingDeadline) {
        timer = setTimeout(() => void poll(), 5000);
      }
    };
    const listener = AppState.addEventListener('change', next => { if (next === 'active') setMemberRevision(revision => revision + 1); });
    void poll();
    return () => { controller.abort(); listener.remove(); clearTimeout(timer); };
  }, [activeId, memberEnabled, memberRevision, memberToken]);
  const [draft, updateDraft] = useState('');
  const draftRef = useRef('');
  const draftRevision = useRef(0);
  const selectionRevision = useRef(0);
  const researchRequest = useRef<AbortController | null>(null);
  const [researchBusy, setResearchBusy] = useState(false);
  const setDraft = (value: string) => {
    draftRevision.current++;
    draftRef.current = value;
    updateDraft(value);
  };
  const [model, setModel] = useState<AiModel>('deepseek-flash');
  const [think, setThink] = useState(false);
  const [financialAi, setFinancialAi] = useState(false);
  const [plugin, setPlugin] = useState<ChatPlugin | null>(null);
  const [phase, setPhase] = useState<'idle' | 'waiting' | 'thinking' | 'responding'>('idle');
  const generation = useRef(0);
  const [privacyEpoch, setPrivacyEpoch] = useState(0);
  const mounted = useRef(true);
  const shortRequests = useRef(new Set<AbortController>());
  const inflight = useRef<ActiveRequest | null>(null);
  const continuation = useRef<({ key: string; controller: AbortController } & ToolResumeTarget) | null>(null);
  const continuedInvocations = useRef(new Set<string>());
  const authLock = useRef(false);
  const pendingAuth = useRef<{ version: number; result: AuthResponse } | null>(null);
  const [recommendations, setRecommendations] = useState<RecommendationMap>({});
  const [recommendationCoverage, setRecommendationCoverage] = useState<Record<string, string[]>>({});
  const recommendationsRef = useRef<RecommendationMap>({});
  const [recommendationError, setRecommendationError] = useState<{ recordId: string; code: string } | null>(null);
  const [recommendationBusy, setRecommendationBusy] = useState<{ recordId: string; candidateId: string } | null>(null);
  const [recommendationCursor, setRecommendationCursor] = useState<string | null>(null);
  const [recommendationHistoryError, setRecommendationHistoryError] = useState(false);
  const [pendingRecommendation, setPendingRecommendation] = useState<PendingRecommendation | null>(null);
  const pendingRecommendationRef = useRef<PendingRecommendation | null>(null);
  const recommendationRequest = useRef<AbortController | null>(null);
  const recommendationLoad = useRef<AbortController | null>(null);
  const recommendationSelection = useRef<AbortController | null>(null);
  const recommendationAttempts = useRef(new Map<string, string>());
  const recommendationDrafts = useRef(new Map<string, string>());
  const recommendationEpoch = useRef(0);
  const rememberRecommendations = (values: Recommendation[]) => {
    recommendationsRef.current = mergeRecommendations(recommendationsRef.current, values);
    setRecommendations(recommendationsRef.current);
  };
  const rememberPendingRecommendation = (value: PendingRecommendation | null) => {
    pendingRecommendationRef.current = value; setPendingRecommendation(value);
  };
  const stopRecommendations = () => {
    recommendationEpoch.current++;
    recommendationRequest.current?.abort(); recommendationRequest.current = null;
    recommendationLoad.current?.abort(); recommendationLoad.current = null;
    recommendationSelection.current?.abort(); recommendationSelection.current = null;
    if (mounted.current) setRecommendationBusy(null);
  };

  const updateItems = (update: (current: Conversation[]) => Conversation[]) => {
    list.current = update(list.current);
    if (mounted.current) setItems(list.current);
  };
  const writerFor = (account: AuthResponse) => {
    let writer = writers.current.get(account.token);
    if (!writer) {
      writer = createHistoryWriter((id, body) => workbenchRequest({ baseUrl: API_URL, path: `/v1/ai/conversations/${id}`, token: account.token, method: 'POST', body, decode: decodeHistory, transport: expoFetch }), randomUUID);
      writers.current.set(account.token, writer);
    }
    return writer;
  };
  const persist = async (account: AuthResponse, conversation: Conversation, retry = false) => {
    if (conversation.localOnly || conversation.messages.some(message => message.localFinance || message.financeResult)) return false;
    const capability = historyCapabilities.current.get(account.token);
    if (capability === 'session') return true;
    if (capability !== 'cloud') return false;
    try {
      const writer = writerFor(account);
      const durable = { ...conversation, messages: conversation.messages.map(message => {
        const saved = appContinuations.current.get(message.id);
        return saved?.token === account.token && message.content.trim() && saved.sources.length && !splitSourceReferences(message.content).sources.length
          ? { ...message, content: withSourceReferences(message.content, saved.sources, locale) } : message;
      }) };
      if (retry) await writer.retry(durable); else await writer.save(durable);
      if (mounted.current && sessionRef.current?.token === account.token) setHistoryError('');
      return true;
    } catch (error) {
      if (mounted.current && sessionRef.current?.token === account.token) setHistoryError(error instanceof Error ? error.message : 'HISTORY_SAVE_FAILED');
      return false;
    }
  };
  const loadHistory = async (more = false) => {
    const account = sessionRef.current;
    if (!account) return;
    // Local-only is a privacy promise for this login session. A later deployment
    // must not silently upload the conversation on refresh or the next send.
    if (historyCapabilities.current.get(account.token) === 'session') {
      historyReady.current = true;
      setHistoryUnavailable(true); setHistoryCursor(null); setHistoryError(''); setHistoryBusy(false);
      return;
    }
    const epoch = ++historyEpoch.current;
    historyReady.current = false;
    setHistoryBusy(true);
    try {
      const result = await call(`/v1/ai/conversations?limit=20${more && historyCursor ? `&cursor=${historyCursor}` : ''}`, decodeHistoryPage, account.token);
      if (!mounted.current || sessionRef.current?.token !== account.token || epoch !== historyEpoch.current) return;
      historyCapabilities.current.set(account.token, 'cloud');
      historyReady.current = true; setHistoryUnavailable(false);
      const writer = writerFor(account);
      result.items.forEach(item => { if (!hydrated.current.has(item.id)) writer.seed(item.id, item.revision); });
      updateItems(current => {
        const known = new Set(current.map(item => item.id));
        return [...current, ...result.items.filter(item => !known.has(item.id)).map(item => ({ id: item.id, title: item.title, messages: [] }))];
      });
      setHistoryCursor(result.next_cursor); setHistoryError('');
    } catch (error) {
      if (!mounted.current || sessionRef.current?.token !== account.token || epoch !== historyEpoch.current) return;
      // Only a missing collection on an as-yet unsupported server permits local-only
      // history. Detail/write errors or a server already proven capable never downgrade.
      if (error instanceof WorkbenchError && [404, 405].includes(error.status)
        && historyCapabilities.current.get(account.token) !== 'cloud' && !writers.current.has(account.token)) {
        historyCapabilities.current.set(account.token, 'session');
        historyReady.current = true;
        setHistoryUnavailable(true); setHistoryCursor(null); setHistoryError('');
      } else if (error instanceof WorkbenchError && error.status === 401) {
        const version = invalidate(); applySession(null); clearPrivateState(); setAuthError('UNAUTHORIZED');
        await removeToken(account.token).catch(() => { if (isCurrent(version)) setAuthError('STORAGE_ERROR'); });
      } else setHistoryError(errorCode(error));
    }
    finally { if (mounted.current && epoch === historyEpoch.current) setHistoryBusy(false); }
  };
  const select = (id: string | null) => {
    if (activeIdRef.current !== id) { stopRecommendations(); setRecommendationCursor(null); setRecommendationHistoryError(false); }
    selectionRevision.current++; activeIdRef.current = id; setActiveId(id);
  };
  const updateAnswer = (request: ActiveRequest, update: (message: ChatMessage) => ChatMessage) => {
    updateItems(current => current.map(conversation => conversation.id !== request.conversationId ? conversation : {
      ...conversation, messages: conversation.messages.map(message => message.id === request.assistantId ? update(message) : message),
    }));
  };
  const stop = () => {
    stopRecommendations();
    if (continuation.current) {
      const { conversationId, messageId, invocationId } = continuation.current;
      if (mounted.current) setToolResumeTarget({ conversationId, messageId, invocationId });
      continuation.current.controller.abort(); continuation.current = null;
      if (mounted.current) setPhase('idle');
    }
    const request = inflight.current;
    if (!request) return;
    inflight.current = null;
    request.controller.abort();
    updateAnswer(request, message => ({ ...message, status: 'cancelled', ...(request.appToolAttempted ? { errorCode: appContinuations.current.has(request.assistantId) ? 'APP_EXPLANATION_FAILED' : 'APP_QUERY_INTERRUPTED' } : {}) }));
    const account = sessionRef.current;
    const snapshot = list.current.find(item => item.id === request.conversationId);
    if (account && snapshot) void persist(account, snapshot);
    if (mounted.current) setPhase('idle');
  };
  const invalidate = () => {
    generation.current++;
    setPrivacyEpoch(value => value + 1);
    historyEpoch.current++; setHistoryBusy(false);
    consentGate.cancel(); setAiConsentOpen(false);
    stop();
    for (const controller of shortRequests.current) controller.abort();
    shortRequests.current.clear();
    authLock.current = false;
    return generation.current;
  };
  const clearPrivateState = () => {
    setMemberSnapshot(null);
    setMemberError(false);
    recommendationsRef.current = {}; setRecommendations({}); setRecommendationCoverage({}); recommendationAttempts.current.clear(); recommendationDrafts.current.clear();
    rememberPendingRecommendation(null); setRecommendationError(null); setRecommendationCursor(null); setRecommendationHistoryError(false);
    setToolResumeTarget(null);
    continuedInvocations.current.clear();
    appContinuations.current.clear(); setAppActions({}); setAppSources({}); setAppResumeIds([]); clearCompanyResults();
    historyEpoch.current++; hydrated.current.clear(); historyOwner.current = ''; setHistoryCursor(null); setHistoryError(''); setHistoryBusy(false);
    historyReady.current = false; setHistoryUnavailable(false);
    updateItems(() => []); select(null); setDraft(''); setMessageError(''); setPlugin(null);
  };
  const applySession = (value: AuthResponse | null) => {
    if (sessionRef.current?.token !== value?.token) revokeAiConsent();
    if ((sessionRef.current?.user.id ?? null) !== (value?.user.id ?? null)) clearPrivateState();
    sessionRef.current = value; setSession(value);
    if (value && historyOwner.current !== value.token) {
      historyOwner.current = value.token; historyReady.current = false; setHistoryUnavailable(false);
      void loadHistory();
    }
  };
  const isCurrent = (version: number) => mounted.current && generation.current === version;
  const call = async <T,>(path: string, decode: (value: unknown) => T, token?: string, method: 'GET' | 'POST' = 'GET', body?: unknown) => {
    const controller = new AbortController();
    shortRequests.current.add(controller);
    try { return await workbenchRequest({ baseUrl: API_URL, path, decode, token, method, body, signal: controller.signal, transport: expoFetch }); }
    finally { shortRequests.current.delete(controller); }
  };
  const restore = async () => {
    const version = invalidate();
    setAuthBusy(true); setAuthError('');
    let restoredToken: string | null = null;
    try {
      const snapshot = await readSessionSnapshot();
      const token = snapshot.token;
      restoredToken = token;
      if (!isCurrent(version) || snapshot.revision !== getSessionRevision()) return;
      if (!token) { applySession(null); return; }
      if (sessionRef.current && sessionRef.current.token !== token) applySession(null);
      const user = await call('/v1/me', decodeUser, token);
      if (isCurrent(version) && snapshot.revision === getSessionRevision()) applySession({ token, user });
    } catch (error) {
      if (!isCurrent(version)) return;
      setAuthError(errorCode(error));
      if (error instanceof WorkbenchError && error.status === 401) {
        applySession(null);
        if (restoredToken) await removeToken(restoredToken).catch(() => { if (isCurrent(version)) setAuthError('STORAGE_ERROR'); });
      }
    } finally { if (isCurrent(version)) setAuthBusy(false); }
  };

  const onSessionChanged = useEffectEvent((token: string | null) => {
    const pending = pendingAuth.current;
    if (pending && pending.result.token === token && isCurrent(pending.version)) {
      applySession(pending.result);
      return;
    }
    if ((sessionRef.current?.token ?? null) === token) return;
    invalidate(); applySession(null); clearPrivateState(); setAuthBusy(false); setAuthOpen(false); setAuthError('');
    if (visible) void restore();
  });
  const onAiConsentChanged = useEffectEvent(() => {
    if (!sessionRef.current || !hasAiConsent(sessionRef.current.token)) {
      consentGate.cancel(); setAiConsentOpen(false); stop();
    }
  });
  const activate = useEffectEvent(() => {
    if (visible) {
      if (!sessionRef.current) void restore();
      else if (!historyReady.current) void loadHistory();
    } else { invalidate(); setAuthBusy(false); setAuthOpen(false); }
  });
  useEffect(() => subscribeSession(onSessionChanged), []);
  useEffect(() => subscribeAiConsent(onAiConsentChanged), []);
  useEffect(() => {
    // Market pages can be visible while this hook's chat surface is hidden.
    // Their transfers still stop when the app leaves the foreground.
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') { researchRequest.current?.abort(); inflight.current?.controller.abort(); stopRecommendations(); }
    });
    return () => subscription.remove();
  }, []);
  const stopOnUnmount = useEffectEvent(() => stop());
  useEffect(() => {
    mounted.current = true;
    const requests = shortRequests.current;
    const epoch = generation;
    const running = inflight;
    return () => {
      mounted.current = false;
      epoch.current++;
      stopOnUnmount();
      running.current = null;
      for (const controller of requests) controller.abort();
    };
  }, []);
  useEffect(() => {
    // Reuse the subscribed session on re-entry; a restore would cancel detail hydration.
    // Mark external-session/history synchronization busy before accepting another send.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    activate();
  }, [visible]);
  useEffect(() => {
    // The shell already includes foreground/focus in visible. Keep this independent
    // of login cancellation and session generations, and stop retries while hidden.
    if (appVisible) statusMonitor.refresh();
    else statusMonitor.pause();
    return () => statusMonitor.pause();
  }, [appVisible, statusMonitor]);

  const authenticate = async (mode: 'login' | 'register', fields: { handle: string; password: string; display_name?: string }) => {
    if (authLock.current) return false;
    const version = invalidate();
    authLock.current = true; setAuthBusy(true); setAuthError('');
    try {
      const result = await call(`/v1/auth/${mode}`, decodeAuth, undefined, 'POST', fields);
      if (!isCurrent(version)) return false;
      pendingAuth.current = { version, result };
      let stored: boolean;
      try { stored = await writeToken(result.token, () => isCurrent(version)); }
      catch { throw new ChatError('STORAGE_ERROR'); }
      finally { if (pendingAuth.current?.version === version) pendingAuth.current = null; }
      if (!stored || !isCurrent(version)) return false;
      applySession(result); setAuthOpen(false);
      return true;
    } catch (error) { if (isCurrent(version)) setAuthError(errorCode(error)); return false; }
    finally { if (isCurrent(version)) { authLock.current = false; setAuthBusy(false); } }
  };
  const closeAuth = () => { invalidate(); setAuthOpen(false); setAuthBusy(false); setAuthError(''); };
  const logout = async () => {
    const previous = sessionRef.current;
    const version = invalidate();
    applySession(null); clearPrivateState(); setAuthBusy(true); setAuthOpen(false);
    try {
      if (previous) {
        await writers.current.get(previous.token)?.drain();
        invalidateToken(previous.token);
        // Try both independently: a local storage failure must not skip server revocation.
        const [local, remote] = await Promise.allSettled([
          removeToken(previous.token),
          call('/v1/auth/logout', () => undefined, previous.token, 'POST'),
        ]);
        if (isCurrent(version)) setAuthError(local.status === 'rejected' ? 'STORAGE_ERROR' : remote.status === 'rejected' ? 'LOGOUT_UNCONFIRMED' : '');
      }
    } catch { if (isCurrent(version)) setAuthError('LOGOUT_UNCONFIRMED'); }
    finally { if (isCurrent(version)) setAuthBusy(false); }
  };

  const rememberAppResume = (messageId: string, value: AppResume) => {
    appContinuations.current.delete(messageId);
    appContinuations.current.set(messageId, value);
    while (appContinuations.current.size > 20) {
      const oldest = appContinuations.current.keys().next().value;
      if (oldest) appContinuations.current.delete(oldest);
    }
    setAppResumeIds([...appContinuations.current.keys()]);
  };
  const rememberAppActions = (messageId: string, actions: AppNavigationAction[], previousId?: string) => {
    setAppActions(value => Object.fromEntries([...Object.entries(value).filter(([id]) => id !== messageId && id !== previousId), [messageId, actions]].slice(-100)));
  };
  const rememberAppSources = (messageId: string, sources: AppResultSource[], previousId?: string) => {
    setAppSources(value => Object.fromEntries([...Object.entries(value).filter(([id]) => id !== messageId && id !== previousId), [messageId, sources]].slice(-100)));
  };
  const loadRecommendations = async (more = false) => {
    const account = sessionRef.current, id = activeIdRef.current;
    if (!account || !id || !recommendationsVisible || AppState.currentState !== 'active' || status?.recommendations_version !== 1
      || inflight.current || historyCapabilities.current.get(account.token) !== 'cloud' || list.current.find(item => item.id === id)?.localOnly) return;
    recommendationLoad.current?.abort();
    const controller = new AbortController(), epoch = recommendationEpoch.current;
    recommendationLoad.current = controller;
    const current = () => mounted.current && !controller.signal.aborted && epoch === recommendationEpoch.current
      && activeIdRef.current === id && sessionRef.current?.token === account.token && AppState.currentState === 'active';
    try {
      const page = await workbenchRequest({ baseUrl: API_URL, path: `/v1/ai/recommendations?conversation_id=${id}&limit=20${more && recommendationCursor ? `&cursor=${encodeURIComponent(recommendationCursor)}` : ''}`,
        token: account.token, signal: controller.signal, timeoutMs: 5000, decode: decodeRecommendationPage, transport: expoFetch });
      if (page.items.some(item => item.conversation_id !== id)) throw new WorkbenchError('INVALID_RESPONSE');
      if (!current()) return;
      rememberRecommendations(page.items); setRecommendationCursor(page.next_cursor); setRecommendationHistoryError(false);
    } catch { if (current()) setRecommendationHistoryError(true); }
    finally { if (recommendationLoad.current === controller) recommendationLoad.current = null; }
  };
  const createRecommendations = (account: AuthResponse, conversation: Conversation, source: ChatMessage) => {
    if (!recommendationsVisible || status?.recommendations_version !== 1 || !hasAiConsent(account.token) || historyCapabilities.current.get(account.token) !== 'cloud'
      || AppState.currentState !== 'active' || conversation.localOnly || conversation.messages.some(message => message.localFinance || message.financeResult)) return;
    const key = `${conversation.id}:${source.id}`;
    if (recommendationAttempts.current.has(key) || Object.values(recommendationsRef.current).some(item => item.conversation_id === conversation.id && item.source_message_id === source.id)) return;
    const requestId = randomUUID();
    recommendationAttempts.current.set(key, requestId);
    while (recommendationAttempts.current.size > 100) recommendationAttempts.current.delete(recommendationAttempts.current.keys().next().value!);
    recommendationRequest.current?.abort();
    const controller = new AbortController(), epoch = recommendationEpoch.current;
    recommendationRequest.current = controller;
    void workbenchRequest({ baseUrl: API_URL, path: '/v1/ai/recommendations', token: account.token, method: 'POST',
      body: { conversation_id: conversation.id, source_message_id: source.id, request_id: requestId, locale }, signal: controller.signal,
      timeoutMs: 5000, decode: decodeRecommendation, transport: expoFetch }).then(result => {
      if (result.conversation_id !== conversation.id || result.source_message_id !== source.id) return;
      if (!mounted.current || controller.signal.aborted || epoch !== recommendationEpoch.current || sessionRef.current?.token !== account.token
        || activeIdRef.current !== conversation.id || AppState.currentState !== 'active' || !hasAiConsent(account.token)
        || list.current.find(item => item.id === conversation.id)?.messages.find(message => message.id === source.id)?.content !== source.content) return;
      rememberRecommendations([result]);
    }).catch(() => { /* Low priority discovery never changes the answer or its retry state. */ })
      .finally(() => { if (recommendationRequest.current === controller) recommendationRequest.current = null; });
  };
  const restoreRecommendations = useEffectEvent(() => { if (!recommendationsVisible || status?.recommendations_version !== 1) stopRecommendations(); else void loadRecommendations(); });
  useEffect(() => {
    // The feature version may arrive after history hydration. Restoring cards never runs a task.
    restoreRecommendations();
  }, [activeId, recommendationsVisible, status?.recommendations_version, historyBusy, phase]);
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    void readPendingRecommendation(session.user.id).then(value => {
      if (!cancelled && mounted.current && sessionRef.current?.token === session.token && !pendingRecommendationRef.current) rememberPendingRecommendation(value);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [session]);
  const start = (conversation: Conversation, baseMessages: ChatMessage[], invocationIds: string[] = [], clearDraft = false, continuationKey?: string, appResume?: AppResume, recommendationHandoff = false) => {
    if (conversation.localOnly || baseMessages.some(message => message.localFinance || message.financeResult)) {
      setMessageError('LOCAL_FINANCE_PRIVATE'); return false;
    }
    const authenticated = sessionRef.current;
    if (inflight.current || continuation.current || authBusy || historyBusy || historyAction.current || !visible || AppState.currentState !== 'active') return false;
    if (!authenticated) { setAuthOpen(true); return false; }
    if (!historyReady.current || historyOwner.current !== authenticated.token) return false;
    if (!status?.configured) { setMessageError(statusBusy ? 'AI_STATUS_CHECKING' : statusError || 'AI_NOT_CONFIGURED'); return false; }
    if (freeMember && (conversation.plugin || appResume || recommendationHandoff || invocationIds.length)) {
      setMessageError('MEMBERSHIP_REQUIRED'); return false;
    }
    const source = baseMessages.findLast(message => message.role === 'user');
    let context: ReturnType<typeof buildContext>;
    try {
      const lastUser = baseMessages.findLastIndex(message => message.role === 'user');
      context = buildContext(baseMessages.slice(0, lastUser + 1), !freeMember && !conversation.plugin ? guidanceFor(source?.content ?? '') : '');
    }
    catch (error) { setMessageError(errorCode(error)); return false; }
    if (!consentGate.request(authenticated.token, generation.current, { conversation, messages: baseMessages, invocationIds, clearDraft, ...(appResume ? { appResume } : {}), recommendationHandoff })) {
      setAiConsentOpen(true);
      return false;
    }
    const request: ActiveRequest = { id: randomUUID(), conversationId: conversation.id, assistantId: randomUUID(), controller: new AbortController(), generation: generation.current };
    if (writers.current.get(authenticated.token)?.hasPending(conversation.id)) { setHistoryError('HISTORY_SAVE_PENDING'); return false; }
    const selectedPlugin = conversation.plugin;
    const requestModel = freeMember ? 'deepseek-flash' : model;
    const requestThinking = !freeMember && !appResume && !selectedPlugin && !recommendationHandoff && think;
    const appEnabled = !freeMember && !selectedPlugin && !requestThinking && status.app_tools_version === 1;
    const companyEnabled = appEnabled && status.company_research_version === 1;
    const filingEnabled = appEnabled && status.filing_research_version === 1;
    if (appResume && appResume.context.some(item => item.name === 'company_filings' || item.name === 'company_filing') && !filingEnabled) { setMessageError('APP_RESULT_RELOAD'); return false; }
    if (appResume && appResume.context.some(item => item.name === 'company_search' || item.name === 'company_research') && !companyEnabled) { setMessageError('APP_RESULT_RELOAD'); return false; }
    if (appResume && (!appEnabled || appResume.token !== authenticated.token || appResume.conversationId !== conversation.id)) { setMessageError('APP_RESULT_RELOAD'); return false; }
    const answer: ChatMessage = { id: request.assistantId, role: 'assistant', content: appResume?.text ?? '', status: 'pending', model: requestModel, thinking: requestThinking, contextLimited: context.limited, toolInvocationIds: invocationIds };
    inflight.current = request;
    if (appResume) {
      request.appToolAttempted = true;
      appContinuations.current.delete(appResume.messageId);
      rememberAppResume(answer.id, { ...appResume, messageId: answer.id });
      rememberAppActions(answer.id, appResume.actions, appResume.messageId);
      rememberAppSources(answer.id, appResume.sources, appResume.messageId);
    }
    const next = { ...conversation, messages: [...baseMessages, answer] };
    updateItems(current => current.some(item => item.id === next.id) ? current.map(item => item.id === next.id ? next : item) : [next, ...current]);
    hydrated.current.add(next.id);
    select(next.id); setPhase('waiting'); setMessageError('');
    const current = () => isCurrent(request.generation) && inflight.current === request && !request.controller.signal.aborted && AppState.currentState === 'active' && sessionRef.current?.token === authenticated.token && activeIdRef.current === request.conversationId;
    void (async () => {
      if (!await persist(authenticated, next)) {
        if (current()) { updateAnswer(request, message => ({ ...message, status: 'error', errorCode: 'HISTORY_SAVE_FAILED' })); if (clearDraft) setDraft(baseMessages.findLast(message => message.role === 'user')?.content ?? ''); }
        return;
      }
      if (!current()) return;
      // Both requests start only after the user turn is durable. Discovery has its own
      // cancellation and budget, so a slow card cannot delay the streaming answer.
      if (!freeMember && source && !invocationIds.length && !continuationKey && !appResume && !recommendationHandoff) createRecommendations(authenticated, next, source);
      if (continuationKey) { continuedInvocations.current.add(continuationKey); setToolResumeTarget(null); }
      const appContext: AppToolContext[] = appResume ? [...appResume.context] : [];
      const seen = new Set(appContext.map(item => JSON.stringify({ name: item.name, arguments: item.arguments })));
      let publicText = appResume?.text ?? '';
      let actions = appResume?.actions ?? [];
      let sources = appResume?.sources ?? [];
      let finalOnly = Boolean(appResume);
      const saveAppResume = () => {
        if (!appContext.length || !current()) return;
        rememberAppResume(answer.id, { messageId: answer.id, token: authenticated.token, conversationId: conversation.id, messages: baseMessages, context: [...appContext], text: publicText, actions: [...actions], sources: [...sources] });
      };
      const timer = setTimeout(() => { request.timedOut = true; request.controller.abort(); }, 190000);
      try {
        for (let turn = 0; turn < 4; turn++) {
          if (!current()) return;
          let appCall: AppCommand | null = null;
          let receivedText = '';
          if (appContext.length) { request.appPhase = 'analyzing'; setPhase('thinking'); }
          const outgoing = fitChatRequestHistory({
            model: requestModel, thinking: requestThinking, messages: context.messages,
            ...(memberEnabled && source ? { conversation_id: next.id, turn_id: source.id } : {}),
            ...(appEnabled ? { app_tools_version: 1 as const, ...(companyEnabled ? { company_research_version: 1 as const } : {}), ...(filingEnabled ? { filing_research_version: 1 as const } : {}), app_context: appContext, ...(finalOnly ? { app_final_only: true } : {}) } : {}),
            ...(selectedPlugin ? { plugin_connection_id: selectedPlugin.id, tool_invocation_ids: invocationIds, ...(status.automatic_readonly_tools === true ? { automatic_readonly_tools: true } : {}) } : {}),
          });
          if (outgoing.messages.length < context.messages.length) {
            context = { messages: outgoing.messages, limited: true };
            updateAnswer(request, message => ({ ...message, contextLimited: true }));
          }
          await streamChat({ baseUrl: API_URL, token: authenticated.token, request: outgoing, signal: request.controller.signal, transport: expoFetch,
          onEvent: event => {
            if (!current()) return;
            if (event.type === 'status') setPhase(event.phase);
            if (event.type === 'delta') {
              receivedText += event.text;
              setPhase('responding');
              updateAnswer(request, message => ({ ...message, content: receivedText, status: 'streaming', errorCode: undefined }));
            }
            if (event.type === 'app_tool') {
              if (!appEnabled || appCall || finalOnly || appContext.length >= 3) throw new ChatError('INVALID_RESPONSE');
              if ((event.name === 'company_filings' || event.name === 'company_filing') && !filingEnabled) throw new ChatError('INVALID_RESPONSE');
              if ((event.name === 'company_search' || event.name === 'company_research') && !companyEnabled) throw new ChatError('INVALID_RESPONSE');
              request.appToolAttempted = true;
              appCall = validateAppCommand({ name: event.name, arguments: event.arguments });
            }
            if (event.type === 'tool_proposal') {
              if (event.connection_id !== selectedPlugin?.id) { request.controller.abort(); return; }
              if (event.automatic === true && status.automatic_readonly_tools === true) request.automaticInvocationId = event.invocation_id;
              updateAnswer(request, message => ({ ...message, toolProposalId: event.invocation_id }));
            }
            if (event.type === 'done' && !appCall) {
              request.appPhase = undefined;
              updateAnswer(request, message => ({ ...message, content: event.finish_reason === 'stop' && receivedText.trim() && sources.length ? withSourceReferences(receivedText, sources, locale) : receivedText || publicText,
                status: event.finish_reason === 'tool_calls' && message.toolProposalId ? 'tool' : finishStatus(event.finish_reason, receivedText),
                finishReason: event.finish_reason, usage: event.usage, ...(event.finish_reason === 'stop' && receivedText.trim() ? { errorCode: undefined } : {}) }));
            }
          } });
          if (!current()) return;
          if (!appCall) {
            const completed = list.current.find(item => item.id === conversation.id)?.messages.find(item => item.id === answer.id)?.status === 'complete';
            if (appContext.length && !completed) {
              saveAppResume();
              updateAnswer(request, message => ({ ...message, errorCode: 'APP_EXPLANATION_FAILED' }));
            } else { appContinuations.current.delete(answer.id); setAppResumeIds(ids => ids.filter(id => id !== answer.id)); }
            return;
          }
          const command = validateAppCommand(appCall);
          const signature = JSON.stringify(command);
          let result;
          if (seen.has(signature)) {
            result = { text: locale === 'zh' ? '这次请求已处理，不重复查询。请根据已取得资料继续解释。' : 'This request was already handled. Use the available result without repeating the lookup.', actions: [], data: { repeated: true } };
            finalOnly = true;
          } else {
            seen.add(signature);
            request.appPhase = 'reading'; setPhase('thinking');
            result = await executeAppCommand(command, locale, { signal: request.controller.signal, transport: expoFetch,
              ...(memberEnabled ? { token: authenticated.token } : {}) });
          }
          if (!current()) return;
          const coveredModule = completedRecommendationModule(command, result);
          if (source && coveredModule) {
            const key = recommendationTurnKey(conversation.id, source.id);
            setRecommendationCoverage(previous => Object.fromEntries([...Object.entries(previous).filter(([id]) => id !== key), [key, [...new Set([...(previous[key] ?? []), coveredModule])]]].slice(-100)));
          }
          const encoded = appResultContext(result);
          if (appContext.reduce((total, item) => total + Array.from(item.result).length, 0) + Array.from(encoded).length > 24000) throw new ChatError('RESPONSE_TOO_LARGE');
          appContext.push({ ...command, result: encoded });
          publicText = [...new Set([publicText, result.text].filter(Boolean))].join('\n\n');
          actions = mergeAppActions(actions, result.actions);
          sources = mergeAppSources(sources, result.sources ?? []);
          rememberAppActions(answer.id, actions);
          rememberAppSources(answer.id, sources);
          request.appPhase = 'analyzing'; setPhase('thinking');
          updateAnswer(request, message => ({ ...message, content: publicText, status: 'pending', errorCode: undefined }));
          saveAppResume();
          const snapshot = list.current.find(item => item.id === conversation.id);
          // Persist a recoverable checkpoint without presenting a failure in the live UI.
          const checkpoint = snapshot && { ...snapshot, messages: snapshot.messages.map(message => message.id === answer.id
            ? { ...message, status: 'incomplete' as const, errorCode: 'APP_QUERY_INTERRUPTED' } : message) };
          if (!checkpoint || !await persist(authenticated, checkpoint)) {
            if (current()) updateAnswer(request, message => ({ ...message, status: 'error', errorCode: 'HISTORY_SAVE_FAILED' }));
            return;
          }
          if (appContext.length === 3) finalOnly = true;
        }
      } finally { clearTimeout(timer); }

    })().catch(async error => {
      if (!isCurrent(request.generation) || inflight.current !== request || sessionRef.current?.token !== authenticated.token) return;
      if (error instanceof ChatError && error.status === 401) {
        const version = invalidate(); applySession(null); clearPrivateState(); setAuthError('UNAUTHORIZED'); setAuthOpen(true);
        await removeToken(authenticated.token).catch(() => { if (isCurrent(version)) setAuthError('STORAGE_ERROR'); });
        return;
      }
      const originalCode = error instanceof ChatError ? error.code : error instanceof Error ? error.message : 'REQUEST_FAILED';
      const code = request.appToolAttempted && ['REQUEST_TOO_LARGE', 'RESPONSE_TOO_LARGE', 'APP_RESULT_TOO_LARGE'].includes(originalCode) ? 'APP_CONTEXT_TOO_LARGE'
        : request.appToolAttempted && (request.timedOut || ['AI_TIMEOUT', 'REQUEST_TIMEOUT'].includes(originalCode)) ? appContinuations.current.has(answer.id) && request.appPhase !== 'reading' ? 'APP_ANALYSIS_TIMEOUT' : 'APP_QUERY_TIMEOUT'
        : request.appToolAttempted && ['AI_RATE_LIMITED', 'AI_BUSY', 'RATE_LIMITED'].includes(originalCode) ? 'APP_ANALYSIS_BUSY'
        : request.appToolAttempted ? appContinuations.current.has(answer.id) ? 'APP_EXPLANATION_FAILED' : 'APP_QUERY_INTERRUPTED'
        : request.controller.signal.aborted ? request.timedOut ? 'REQUEST_TIMEOUT' : 'CANCELLED' : errorCode(error);
      updateAnswer(request, message => ({ ...message, status: code === 'CANCELLED' ? 'cancelled' : 'error', errorCode: code }));
      if (code === 'FREE_CHAT_LIMIT' || code === 'MEMBERSHIP_REQUIRED') {
        setMessageError(code);
        if (clearDraft && !draftRef.current.trim() && source) setDraft(source.content);
      }
    }).finally(async () => {
      const final = list.current.find(item => item.id === request.conversationId);
      let saved = false;
      if (final && sessionRef.current?.token === authenticated.token && !writers.current.get(authenticated.token)?.hasPending(final.id)) saved = await persist(authenticated, final);
      const stillActive = inflight.current === request;
      if (stillActive) { inflight.current = null; if (mounted.current) setPhase('idle'); }
      if (memberEnabled && mounted.current && sessionRef.current?.token === authenticated.token) refreshMembership();
      if (stillActive && !saved && isCurrent(request.generation) && request.automaticInvocationId && final?.messages.at(-1)?.status === 'tool') {
        setToolResumeTarget({ conversationId: request.conversationId, messageId: request.assistantId, invocationId: request.automaticInvocationId });
      }
      if (stillActive && saved && !request.controller.signal.aborted && isCurrent(request.generation)
        && activeIdRef.current === request.conversationId && final?.messages.at(-1)?.status === 'tool' && request.automaticInvocationId) {
        void resumeTool(request.assistantId, request.automaticInvocationId);
      }
    });
    return true;
  };
  // Legacy bank commands may already have prepared a proposal before losing the response.
  // Only their explicit retry reuses the original identity; all new messages use the model.
  const recoverBankCommand = (conversation: Conversation, baseMessages: ChatMessage[], retryAnswer: ChatMessage) => {
    if (conversation.localOnly || baseMessages.some(message => message.localFinance || message.financeResult)) return false;
    if (!retryAnswer.bankCommand) return false;
    const intent = parseBankIntent(baseMessages.findLast(message => message.role === 'user')?.content ?? '');
    const authenticated = sessionRef.current;
    if (inflight.current || continuation.current || authBusy || historyBusy || historyAction.current) return false;
    if (!authenticated) { setAuthOpen(true); return false; }
    if (!historyReady.current || historyOwner.current !== authenticated.token) return false;
    if (writers.current.get(authenticated.token)?.hasPending(conversation.id)) { setHistoryError('HISTORY_SAVE_PENDING'); return false; }
    const text = (zh: string, en: string) => authenticated.user.locale === 'en' ? en : zh;
    const selectedBankId = bankIdForPlugin(conversation.plugin);
    const sourceBankId = intent.kind === 'transfer' ? intent.fromBankId ?? selectedBankId : selectedBankId;
    // A bank command cannot silently change the plugin attached to an existing conversation.
    const mismatch = !!conversation.plugin && sourceBankId !== selectedBankId;
    const request: ActiveRequest = { id: randomUUID(), conversationId: conversation.id, assistantId: retryAnswer.id, controller: new AbortController(), generation: generation.current };
    const answer: ChatMessage = { id: request.assistantId, role: 'assistant', content: '', status: 'pending', bankCommand: true };
    inflight.current = request;
    let next: Conversation = { ...conversation, messages: [...baseMessages, answer] };
    const publish = () => updateItems(items => items.some(item => item.id === next.id) ? items.map(item => item.id === next.id ? next : item) : [next, ...items]);
    const current = () => isCurrent(request.generation) && inflight.current === request && sessionRef.current?.token === authenticated.token;
    const reply = (content: string) => { if (current()) updateAnswer(request, message => ({ ...message, content, status: 'complete' })); };
    publish(); hydrated.current.add(next.id); select(next.id); setPhase('waiting'); setMessageError('');
    void (async () => {
      let guidance = '';
      if (mismatch) guidance = text('这条对话正在使用另一插件。请先在钱包或银行插件页选择付款银行，再开始新对话。', 'This chat is using another plugin. Select the source bank in Wallet or Bank plugins to start a new chat.');
      else if (intent.kind === 'unsupported') {
        const reasons: Record<string, [string, string]> = {
          NEGATED_OR_CANCELLED: ['我没有发起转账。已有待确认转账请点击卡片里的取消按钮。', 'I have not initiated a transfer. Cancel any pending transfer using its card.'],
          REAL_ACCOUNT_UNSUPPORTED: ['当前只支持你的模拟账户或虚构收款人陈小明，请不要填写真实卡号或手机号。', 'Use your simulated accounts or the fictional recipient Chen Xiaoming. Do not enter real card or phone numbers.'],
          SCHEDULED_TRANSFER: ['当前支持即时模拟转账，预约和定期转账还未开放。', 'Immediate demo transfers are available; scheduled and recurring transfers are not.'],
          CURRENCY_NOT_HKD: ['当前银行插件只支持模拟港币，请用 HKD 金额重新填写。', 'Bank plugins support simulated HKD only. Enter the amount in HKD.'],
          INVALID_AMOUNT: ['请填写大于零、最多两位小数的港币金额。', 'Enter a positive HKD amount with at most two decimal places.'],
        };
        guidance = text(...(reasons[intent.reason] ?? ['这条指令还不够明确。请一次填写一笔转账，例如：从汇丰转 500 港币到陈小明的中银香港。', 'Please specify one transfer, for example: Transfer HKD 500 from HSBC to Chen at BOCHK.']));
      } else if (intent.kind === 'transfer') {
        const missing = [!sourceBankId ? text('付款银行', 'source bank') : '', !intent.toBankId ? text('收款银行', 'destination bank') : '', !intent.recipient ? text('收款人（自己或陈小明）', 'recipient (yourself or Chen Xiaoming)') : '', intent.amountMinor === undefined ? text('港币金额', 'HKD amount') : ''].filter(Boolean);
        if (missing.length) guidance = text(`还需要${missing.join('、')}。请补全后发送完整转账指令；目前没有发起转账。`, `Please include ${missing.join(', ')} in a complete transfer instruction. No transfer has been initiated.`);
        else if (intent.recipient === 'me' && sourceBankId === intent.toBankId) guidance = text('付款和收款是同一个账户，请选择另一家收款银行。', 'The source and destination are the same account. Choose another destination bank.');
        else if (intent.memo !== undefined && (Array.from(intent.memo).length > 120 || /[\u0000-\u001f\u007f]/.test(intent.memo))) guidance = text('备注最多 120 个字符，且不能包含换行或控制字符。', 'The memo must be at most 120 characters without line breaks or control characters.');
      }
      if (!guidance && !sourceBankId) guidance = text('请先在钱包或银行插件页选择一家已添加的银行。', 'Select an added bank in Wallet or Bank plugins first.');
      if (guidance) {
        next = { ...next, messages: [...baseMessages, { ...answer, status: 'complete', content: guidance }] };
        if (!current()) return;
        publish();
        if (!await persist(authenticated, next) && current()) setHistoryError('HISTORY_SAVE_FAILED');
        return;
      }
      // Reading an existing account never opens or adds a bank on the user's behalf.
      const wallet = await workbenchRequest({ baseUrl: API_URL, path: '/v1/banking/wallet', token: authenticated.token, decode: decodeBankWallet, signal: request.controller.signal, transport: expoFetch });
      if (!current()) return;
      const account = wallet.accounts.find(item => item.bank_id === sourceBankId);
      if (!account?.connection_id) { reply(text('请先在钱包或银行插件页添加付款银行，再回到这里转账。', 'Add the source bank in Wallet or Bank plugins, then return here.')); return; }
      if (intent.kind === 'transfer' && intent.recipient === 'me' && !wallet.accounts.some(item => item.bank_id === intent.toBankId && item.connection_id)) {
        reply(text('请先在钱包添加你自己的收款银行。当前没有创建转账。', 'Add your destination bank in Wallet first. No transfer has been created.')); return;
      }
      const connection = await workbenchRequest({ baseUrl: API_URL, path: `/v1/plugins/connections/${account.connection_id}`, token: authenticated.token, decode: decodePluginConnection, signal: request.controller.signal, transport: expoFetch });
      if (!current()) return;
      if (bankIdForPlugin(connection) !== sourceBankId || connection.status !== 'ready' || (conversation.plugin && conversation.plugin.id !== connection.id)) throw new WorkbenchError('BANK_NOT_CONNECTED');
      const selected: ChatPlugin = { id: connection.id, title: connection.title, endpoint_url: connection.endpoint_url, connection_kind: connection.connection_kind, builtin_service_id: connection.builtin_service_id };
      next = { ...next, plugin: selected };
      publish(); setPlugin(selected); setThink(false);
      // The assistant ID is durable before prepare and reused after timeout/restart.
      if (!await persist(authenticated, next)) { if (current()) updateAnswer(request, message => ({ ...message, status: 'error', errorCode: 'HISTORY_SAVE_FAILED' })); return; }
      if (!current()) return;
      let toolName: string, argumentsValue: JsonObject;
      if (intent.kind === 'transfer') {
        toolName = 'bank_transfer';
        argumentsValue = { to_bank_id: intent.toBankId, recipient: intent.recipient === 'me' ? 'self' : 'demo_chen', amount_minor: intent.amountMinor, ...(intent.memo === undefined ? {} : { memo: intent.memo }) };
      } else { toolName = intent.kind === 'history' ? 'bank_transactions' : 'bank_balance'; argumentsValue = intent.kind === 'history' ? { limit: 20 } : {}; }
      const invocation = await workbenchRequest({ baseUrl: API_URL, path: '/v1/plugins/invocations', token: authenticated.token, method: 'POST', body: { connection_id: selected.id, tool_name: toolName, arguments: argumentsValue, idempotency_key: answer.id }, decode: decodeInvocation, signal: request.controller.signal, transport: expoFetch });
      if (!current()) return;
      if (invocation.connection_id !== selected.id || bankIdForPlugin(invocation) !== sourceBankId || invocation.tool_name !== toolName
        || (toolName === 'bank_transfer' && (!bankTransferArguments(invocation) || invocation.arguments.to_bank_id !== argumentsValue.to_bank_id || invocation.arguments.recipient !== argumentsValue.recipient || invocation.arguments.amount_minor !== argumentsValue.amount_minor || (invocation.arguments.memo ?? '') !== (argumentsValue.memo ?? '')))) throw new WorkbenchError('INVALID_RESPONSE');
      updateAnswer(request, message => ({ ...message, status: 'tool', toolProposalId: invocation.id,
        content: text(`已通过${getBank(sourceBankId!).zh}插件准备好${toolName === 'bank_transfer' ? '转账' : '查询'}。请核对下方信息并确认。`, `The ${getBank(sourceBankId!).en} plugin has prepared your ${toolName === 'bank_transfer' ? 'transfer' : 'query'}. Review and confirm below.`) }));
    })().catch(async error => {
      if (!current()) return;
      if (error instanceof WorkbenchError && error.status === 401) {
        const version = invalidate(); applySession(null); clearPrivateState(); setAuthError('UNAUTHORIZED'); setAuthOpen(true);
        await removeToken(authenticated.token).catch(() => { if (isCurrent(version)) setAuthError('STORAGE_ERROR'); });
        return;
      }
      updateAnswer(request, message => ({ ...message, status: 'error', errorCode: errorCode(error), content: text('银行请求未完成。可以重试读取原提案；不会自动确认转账。', 'The bank request did not complete. Retry to recover the original proposal; transfers are never confirmed automatically.') }));
    }).finally(() => {
      const final = list.current.find(item => item.id === request.conversationId);
      if (final && sessionRef.current?.token === authenticated.token && !writers.current.get(authenticated.token)?.hasPending(final.id)) void persist(authenticated, final);
      if (inflight.current === request) { inflight.current = null; if (mounted.current) setPhase('idle'); }
    });
    return true;
  };
  const addLocalFinance = (turn: LocalFinanceTurn, continueLocal = false) => {
    if (freeMember) { setMessageError('MEMBERSHIP_REQUIRED'); return false; }
    if (authBusy || historyAction.current) return false;
    const previous = continueLocal ? list.current.find(item => item.id === activeIdRef.current) ?? null : null;
    if (previous && !previous.localOnly) return false;
    let next: Conversation;
    try { next = appendLocalFinanceTurn(previous, turn, randomUUID); }
    catch (error) {
      setMessageError(error instanceof Error && ['LOCAL_FINANCE_LIMIT', 'MESSAGE_TOO_LONG', 'LOCAL_FINANCE_PRIVATE'].includes(error.message) ? error.message : 'VALIDATION_ERROR');
      return false;
    }
    consentGate.cancel(); setAiConsentOpen(false); stop(); setToolResumeTarget(null);
    setPlugin(null); setThink(false); setFinancialAi(false); setMessageError(''); setDraft('');
    hydrated.current.add(next.id);
    updateItems(current => current.some(item => item.id === next.id) ? current.map(item => item.id === next.id ? next : item) : [next, ...current]);
    select(next.id); setPhase('idle');
    return true;
  };
  const send = (value: string) => {
    if (inflight.current || historyBusy || (activeIdRef.current && !hydrated.current.has(activeIdRef.current))) return false;
    const trimmed = value.trim();
    if (!trimmed) return false;
    if (freeMember && (remainingFree === 0 || messageError === 'FREE_CHAT_LIMIT')) {
      setMessageError('FREE_CHAT_LIMIT'); return false;
    }
    const active = list.current.find(item => item.id === activeIdRef.current);
    if (active?.localOnly) return addLocalFinance(respondToFinanceText(trimmed, locale) ?? localFinanceHelp(locale, trimmed), true);
    if (!freeMember && !financialAi && !isFinancialAiConversation(active) && !plugin && !active?.plugin) {
      const financial = respondToFinanceText(trimmed, locale);
      if (financial) return addLocalFinance(financial);
    }
    const current = list.current.find(item => item.id === activeIdRef.current) ?? { id: randomUUID(), title: financialAi ? financialAiTitle(trimmed, locale) : Array.from(trimmed).slice(0, 24).join(''), messages: [], ...(plugin ? { plugin } : {}) };
    if (current.messages.at(-1) && appContinuations.current.has(current.messages.at(-1)!.id) && current.messages.findLast(message => message.role === 'user')?.content === trimmed) return resumeAppResult(current.messages.at(-1)!.id);
    const lastError = current.messages.at(-1)?.errorCode;
    if ((lastError === 'HISTORY_SAVE_FAILED' || lastError === 'FREE_CHAT_LIMIT' || lastError === 'MEMBERSHIP_REQUIRED')
      && current.messages.findLast(message => message.role === 'user')?.content === trimmed) {
      const base = prepareRetry(current);
      return base ? start(current, base, [], true) : false;
    }
    return start(current, [...current.messages, { id: randomUUID(), role: 'user', content: trimmed, status: 'complete' }], [], true);
  };
  const resumeAppResult = (messageId: string) => {
    const saved = appContinuations.current.get(messageId);
    if (list.current.find(item => item.id === activeIdRef.current)?.messages.find(item => item.id === messageId)?.errorCode === 'APP_CONTEXT_TOO_LARGE') { setMessageError('APP_CONTEXT_TOO_LARGE'); return false; }
    const conversation = list.current.find(item => item.id === activeIdRef.current);
    if (!saved || !conversation || conversation.plugin || conversation.localOnly || conversation.id !== saved.conversationId
      || conversation.messages.at(-1)?.id !== messageId || saved.token !== sessionRef.current?.token
      || writers.current.get(saved.token)?.hasPending(conversation.id)) return false;
    return start(conversation, saved.messages, [], false, undefined, saved);
  };
  const retry = () => {
    if (inflight.current || authBusy || historyBusy || historyAction.current || historyError) return;
    const conversation = list.current.find(item => item.id === activeIdRef.current);
    if (conversation?.localOnly) return;
    const base = conversation ? prepareRetry(conversation) : null;
    if (conversation && base) {
      const last = conversation.messages.at(-1);
      if (last && (last.errorCode === 'APP_CONTEXT_TOO_LARGE' || isAppRecoveryError(last.errorCode) && !canResumeAppResult(last.id))) {
        const question = base.findLast(message => message.role === 'user')?.content;
        if (draftRef.current.trim() && draftRef.current !== question) { setMessageError('DRAFT_NOT_EMPTY'); return; }
        if (question) { newConversation(); setDraft(question); }
        return;
      }
      if (last && canResumeAppResult(last.id)) { resumeAppResult(last.id); return; }
      if (last?.bankCommand) recoverBankCommand(conversation, base, last);
      else start(conversation, base, last?.toolInvocationIds ?? []);
    }
  };
  const canResumeAppResult = (messageId: string) => {
    const saved = appContinuations.current.get(messageId);
    const message = list.current.find(item => item.id === activeIdRef.current)?.messages.find(item => item.id === messageId);
    return Boolean(saved && saved.token === sessionRef.current?.token && saved.conversationId === activeIdRef.current
      && status?.app_tools_version === 1 && message?.errorCode !== 'APP_CONTEXT_TOO_LARGE'
      && !saved.context.some(item => ['company_search', 'company_research'].includes(item.name) && status.company_research_version !== 1)
      && !saved.context.some(item => ['company_filings', 'company_filing'].includes(item.name) && status.filing_research_version !== 1));
  };
  const cancelAiSharing = () => { consentGate.cancel(); setAiConsentOpen(false); };
  const confirmAiSharing = () => {
    const pending = consentGate.approve(sessionRef.current?.token ?? '', generation.current);
    setAiConsentOpen(false);
    if (!pending || !mounted.current) return;
    if (start(pending.conversation, pending.messages, pending.invocationIds, false, undefined, pending.appResume, pending.recommendationHandoff) && pending.clearDraft
      && draft.trim() === pending.messages.at(-1)?.content) setDraft('');
  };
  const newConversation = () => { cancelAiSharing(); stop(); setToolResumeTarget(null); select(null); setDraft(''); setMessageError(''); setFinancialAi(false); };
  const newFinancialAi = () => { newConversation(); setPlugin(null); setFinancialAi(true); };
  const prepareResearchDraft = async (value: string, conversationId?: string, signal?: AbortSignal): Promise<boolean> => {
    const text = value.trim();
    if (!text || Array.from(text).length > 12000 || !mounted.current || AppState.currentState !== 'active'
      || signal?.aborted || researchRequest.current || inflight.current || continuation.current || authBusy || aiConsentOpen
      || authLock.current || historyBusy || historyAction.current || draftRef.current.trim()) return false;
    try {
      // Use the actual send limit, including the research guidance overhead.
      buildContext([{ id: 'research-draft', role: 'user', content: text, status: 'complete' }], guidanceFor(text));
    } catch { return false; }
    const account = sessionRef.current;
    const eligible = (item: Conversation | undefined) => !!item && !item.localOnly && !item.plugin
      && !item.messages.some(message => message.localFinance || message.financeResult || message.bankCommand || message.toolProposalId || message.toolInvocationIds?.length);
    const target = conversationId === undefined ? undefined : list.current.find(item => item.id === conversationId);
    if (conversationId !== undefined && (!account || !eligible(target) || writers.current.get(account.token)?.hasPending(conversationId))) return false;
    const version = generation.current, revision = getSessionRevision();
    const selection = selectionRevision.current, edit = draftRevision.current;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    researchRequest.current = controller;
    shortRequests.current.add(controller);
    historyAction.current = true; setResearchBusy(true);
    const current = () => isCurrent(version) && researchRequest.current === controller && !controller.signal.aborted
      && AppState.currentState === 'active' && getSessionRevision() === revision
      && sessionRef.current?.token === account?.token && selectionRevision.current === selection
      && draftRevision.current === edit && !draftRef.current.trim();
    try {
      if (!account) {
        // A hidden chat may not yet have restored an already-signed-in account.
        // Treat only an actually empty session store as guest; otherwise opening
        // chat would restore that identity and erase a falsely accepted draft.
        const snapshot = await readSessionSnapshot();
        if (!current() || snapshot.token || snapshot.revision !== revision) return false;
      }
      let next = target;
      if (conversationId !== undefined && account && !hydrated.current.has(conversationId)) {
        if (historyCapabilities.current.get(account.token) !== 'cloud') return false;
        const detail = await workbenchRequest({ baseUrl: API_URL, path: `/v1/ai/conversations/${conversationId}`, token: account.token,
          signal: controller.signal, transport: expoFetch, decode: value => {
            // Local-only is never a cloud-history capability, even on malformed input.
            if (value && typeof value === 'object' && 'localOnly' in value && value.localOnly) throw new WorkbenchError('INVALID_RESPONSE');
            return decodeHistory(value);
          } });
        if (!current() || detail.id !== conversationId || !eligible(detail)
          || !eligible(list.current.find(item => item.id === conversationId)) || writers.current.get(account.token)?.hasPending(conversationId)) return false;
        next = restoreHistory(detail);
        writerFor(account).seed(conversationId, detail.revision, true);
      }
      if (!current() || (conversationId !== undefined && (!eligible(next)
        || !eligible(list.current.find(item => item.id === conversationId)) || !account || writers.current.get(account.token)?.hasPending(conversationId)))) return false;
      if (next) {
        updateItems(items => items.map(item => item.id === next.id ? next : item));
        hydrated.current.add(next.id);
      }
      // No model call or history write. Navigation is committed only after loading
      // and all privacy checks succeed; the caller can now open the chat surface.
      cancelAiSharing(); setToolResumeTarget(null); select(conversationId ?? null);
      setPlugin(null); setFinancialAi(true); setMessageError(''); setHistoryError(''); setDraft(text);
      return true;
    } catch {
      return false;
    } finally {
      signal?.removeEventListener('abort', abort);
      shortRequests.current.delete(controller);
      controller.abort();
      if (researchRequest.current === controller) {
        researchRequest.current = null; historyAction.current = false;
        if (mounted.current) setResearchBusy(false);
      }
    }
  };
  const openConversation = async (id: string, replaceLocal = false) => {
    if (historyAction.current) return;
    if (replaceLocal) historyAction.current = true;
    cancelAiSharing(); stop(); setToolResumeTarget(null); select(id); setDraft(''); setMessageError(''); setFinancialAi(isFinancialAiConversation(list.current.find(item => item.id === id)));
    if (list.current.find(item => item.id === id)?.localOnly) {
      setPlugin(null); historyAction.current = false; return;
    }
    const account = sessionRef.current;
    if (!account) { historyAction.current = false; return; }
    if (historyCapabilities.current.get(account.token) === 'session') {
      setPlugin(list.current.find(item => item.id === id)?.plugin ?? null); historyAction.current = false; return;
    }
    if (hydrated.current.has(id) && !replaceLocal) { setPlugin(list.current.find(item => item.id === id)?.plugin ?? null); return; }
    const version = generation.current;
    setHistoryBusy(true);
    try {
      if (replaceLocal) await writerFor(account).drain();
      const detail = await call(`/v1/ai/conversations/${id}`, decodeHistory, account.token);
      if (!isCurrent(version) || sessionRef.current?.token !== account.token || activeIdRef.current !== id) return;
      if (replaceLocal) {
        for (const [key, item] of appContinuations.current) if (item.conversationId === id) appContinuations.current.delete(key);
        setAppResumeIds([...appContinuations.current.keys()]);
        writerFor(account).discard(id, detail.revision);
      } else writerFor(account).seed(id, detail.revision, true);
      hydrated.current.add(id);
      updateItems(current => current.some(item => item.id === id) ? current.map(item => item.id === id ? restoreHistory(detail) : item) : [restoreHistory(detail), ...current]);
      setFinancialAi(isFinancialAiConversation(detail));
      setPlugin(detail.plugin ?? null); setHistoryError('');
    } catch (error) { if (isCurrent(version) && activeIdRef.current === id) setHistoryError(errorCode(error)); }
    finally { if (replaceLocal) historyAction.current = false; if (isCurrent(version)) setHistoryBusy(false); }
  };
  const retryHistory = async () => {
    if (historyAction.current || inflight.current) return;
    const account = sessionRef.current;
    const conversation = list.current.find(item => item.id === activeIdRef.current);
    if (conversation?.localOnly) return;
    if (account && conversation && writers.current.get(account.token)?.hasPending(conversation.id)) {
      historyAction.current = true; setHistoryBusy(true);
      try {
        if (await persist(account, conversation, true)) await persist(account, conversation);
      } finally { historyAction.current = false; if (mounted.current && sessionRef.current?.token === account.token) setHistoryBusy(false); }
    } else if (conversation && !hydrated.current.has(conversation.id)) await openConversation(conversation.id);
    else await loadHistory();
  };
  const selectPlugin = (value: ChatPlugin | null) => {
    newConversation(); setPlugin(value ? chatPluginSnapshot(value) : null); if (value) setThink(false);
    statusMonitor.refresh();
  };
  const resumeTool = async (messageId: string, invocationId: string) => {
    const account = sessionRef.current;
    const conversation = list.current.find(item => item.id === activeIdRef.current);
    if (conversation?.localOnly) return;
    const message = conversation?.messages.at(-1);
    if (!account || !visible || !hasAiConsent(account.token) || !conversation || !conversation.plugin || !message || message.id !== messageId || message.toolProposalId !== invocationId || inflight.current || continuation.current || historyAction.current) return;
    const key = `${account.token}:${conversation.id}:${invocationId}`;
    if (continuedInvocations.current.has(key)) return;
    const ids = [...(message.toolInvocationIds ?? []), invocationId];
    if (ids.length > 8 || new Set(ids).size !== ids.length) { setMessageError('PLUGIN_TURN_LIMIT'); return; }
    const version = generation.current;
    const target = { conversationId: conversation.id, messageId, invocationId };
    const pending = { ...target, key, controller: new AbortController() };
    continuation.current = pending; setPhase('waiting'); setMessageError('');
    const current = () => isCurrent(version) && visible && continuation.current === pending && !pending.controller.signal.aborted
      && sessionRef.current?.token === account.token && activeIdRef.current === conversation.id && hasAiConsent(account.token);
    try {
      const writer = writers.current.get(account.token);
      await writer?.drain();
      if (!current()) return;
      if (writer?.hasPending(conversation.id)) { setToolResumeTarget(target); setHistoryError('HISTORY_SAVE_PENDING'); return; }
      // Read the saved result: neither UI callbacks nor the SSE hint authorize execution.
      const invocation = await workbenchRequest({ baseUrl: API_URL, path: `/v1/plugins/invocations/${invocationId}`, token: account.token,
        signal: pending.controller.signal, decode: decodeInvocation, transport: expoFetch });
      if (!current()) return;
      if (invocation.id !== invocationId || invocation.connection_id !== conversation.plugin.id
        || !['succeeded', 'tool_error'].includes(invocation.status) || invocation.result == null) throw new WorkbenchError('PLUGIN_RESULT_UNAVAILABLE');
      const latest = list.current.find(item => item.id === conversation.id);
      if (latest?.messages.at(-1)?.id !== messageId) return;
      continuation.current = null; setPhase('idle');
      if (!start(latest, latest.messages, ids, false, key)) setToolResumeTarget(target);
    } catch (error) {
      if (!current()) return;
      if (error instanceof WorkbenchError && error.status === 401) {
        const nextVersion = invalidate(); applySession(null); clearPrivateState(); setAuthError('UNAUTHORIZED'); setAuthOpen(true);
        await removeToken(account.token).catch(() => { if (isCurrent(nextVersion)) setAuthError('STORAGE_ERROR'); });
      } else { setToolResumeTarget(target); setMessageError('PLUGIN_CONTINUATION_FAILED'); }
    } finally {
      if (continuation.current === pending) { continuation.current = null; if (mounted.current) setPhase('idle'); }
    }
  };

  const selectRecommendation = async (recordId: string, candidateId: string, continueExisting = false): Promise<RecommendationSelection | null> => {
    if (isRetiredRecommendationId(candidateId)) return null;
    const account = sessionRef.current;
    const record = recommendationsRef.current[recordId], pending = pendingRecommendationRef.current;
    if (record?.candidates.some(candidate => candidate.id === candidateId && candidate.kind === 'module' && isRetiredModuleId(candidate.module))) return null;
    const sourceId = record?.conversation_id ?? (pending?.recordId === recordId && pending.candidateId === candidateId ? pending.sourceConversationId : null);
    if (!account || !recommendationsVisible || AppState.currentState !== 'active' || status?.recommendations_version !== 1 || !sourceId
      || (record && !record.candidates.some(candidate => candidate.id === candidateId))
      || (activeIdRef.current !== sourceId && activeIdRef.current !== pending?.targetConversationId)
      || inflight.current || continuation.current || recommendationSelection.current || historyAction.current || historyBusy || authBusy
      || historyCapabilities.current.get(account.token) !== 'cloud') return null;
    stopRecommendations();
    const controller = new AbortController(), epoch = recommendationEpoch.current;
    const selection = selectionRevision.current;
    recommendationSelection.current = controller;
    setRecommendationBusy({ recordId, candidateId }); setRecommendationError(null);
    const recovery: PendingRecommendation = { recordId, candidateId, sourceConversationId: sourceId,
      ...(pending?.recordId === recordId && pending.candidateId === candidateId && pending.targetConversationId ? { targetConversationId: pending.targetConversationId } : {}) };
    rememberPendingRecommendation(recovery);
    const current = () => mounted.current && !controller.signal.aborted && recommendationSelection.current === controller && epoch === recommendationEpoch.current
      && selection === selectionRevision.current && sessionRef.current?.token === account.token && AppState.currentState === 'active';
    try {
      // Persist only the recovery identifiers before an action with an unknown outcome.
      try { await savePendingRecommendation(account.user.id, recovery); } catch { throw new WorkbenchError('STORAGE_ERROR'); }
      if (!current()) return null;
      await writerFor(account).drain();
      if (!current()) return null;
      if (writerFor(account).hasPending(sourceId)) throw new WorkbenchError('HISTORY_SAVE_PENDING');
      const result = await workbenchRequest({ baseUrl: API_URL, path: `/v1/ai/recommendations/${recordId}/select`, token: account.token,
        method: 'POST', body: { candidate_id: candidateId }, signal: controller.signal, timeoutMs: 12000, decode: decodeSelection, transport: expoFetch });
      if (result.candidate.id !== candidateId) throw new WorkbenchError('INVALID_RESPONSE');
      if (result.candidate.kind === 'module' && isRetiredModuleId(result.candidate.module)) throw new WorkbenchError('RECOMMENDATION_STALE');
      if (!current()) return null;
      if (record) rememberRecommendations([{ ...record, candidates: record.candidates.map(candidate => candidate.id === candidateId ? result.candidate : candidate) }]);
      if (result.conversation) {
        const detail = result.conversation;
        if (detail.id === sourceId || writerFor(account).hasPending(detail.id)) throw new WorkbenchError('HISTORY_SAVE_PENDING');
        const destination = { ...recovery, targetConversationId: detail.id };
        await savePendingRecommendation(account.user.id, destination);
        if (!current()) return null;
        rememberPendingRecommendation(destination);
        writerFor(account).seed(detail.id, detail.revision, true);
        const restored = restoreHistory(detail);
        hydrated.current.add(detail.id);
        updateItems(items => items.some(item => item.id === detail.id) ? items.map(item => item.id === detail.id ? restored : item) : [restored, ...items]);
        recommendationSelection.current = null; setRecommendationBusy(null);
        if (activeIdRef.current !== detail.id) {
          if (activeIdRef.current === sourceId && draftRef.current) {
            recommendationDrafts.current.set(sourceId, draftRef.current);
            while (recommendationDrafts.current.size > 20) recommendationDrafts.current.delete(recommendationDrafts.current.keys().next().value!);
          }
          setDraft('');
        }
        cancelAiSharing(); select(detail.id); setPlugin(restored.plugin ?? null); setFinancialAi(false); setThink(false); setMessageError('');
        // Only a known first creation or an explicit resume can continue an untouched user turn.
        // Existing answers/proposals always remain intact, including an interrupted request.
        if ((result.created || continueExisting) && canContinueRecommendation(restored)) start(restored, restored.messages, [], false, undefined, undefined, true);
      } else if (result.kind === 'navigate') {
        await savePendingRecommendation(account.user.id, null);
        if (!current()) return null;
        rememberPendingRecommendation(null);
      }
      return result;
    } catch (error) {
      if (current()) setRecommendationError({ recordId, code: errorCode(error) });
      return null;
    } finally {
      if (recommendationSelection.current === controller) { recommendationSelection.current = null; if (mounted.current) setRecommendationBusy(null); }
    }
  };
  const recommendationQuestion = (recordId: string) => {
    const record = recommendationsRef.current[recordId];
    return record ? list.current.find(item => item.id === record.conversation_id)?.messages.find(message => message.id === record.source_message_id)?.content ?? '' : '';
  };
  const openRecommendationSource = async () => {
    const pending = pendingRecommendationRef.current, account = sessionRef.current;
    if (!pending || !account) return;
    await openConversation(pending.sourceConversationId);
    const saved = recommendationDrafts.current.get(pending.sourceConversationId);
    if (saved && sessionRef.current?.token === account.token && activeIdRef.current === pending.sourceConversationId && !draftRef.current) {
      setDraft(saved); recommendationDrafts.current.delete(pending.sourceConversationId);
    }
  };

  return {
    session, status, statusError, statusPhase, statusBusy, reconnect: statusMonitor.refresh,
    membership: { enabled: memberEnabled, active: memberActive, status: memberStatus, remaining: remainingFree,
      error: memberError, refresh: refreshMembership },
    authBusy, authOpen, authError, authenticate, logout, closeAuth, restore,
    openAuth: () => { setAuthError(''); setAuthOpen(true); },
    historyError, historyBusy, historyUnavailable, historyCursor, loadHistory, retryHistory,
    reloadCloud: () => { if (activeIdRef.current && !list.current.find(item => item.id === activeIdRef.current)?.localOnly && !historyBusy && !inflight.current) void openConversation(activeIdRef.current, true); },
    items, conversation: items.find(item => item.id === activeId) ?? null, activeId,
    draft, setDraft, model, setModel, think, setThink, phase, busy: phase !== 'idle', messageError, toolResumeTarget,
    send, stop, retry, newConversation, openConversation,
    addLocalFinance: (turn: LocalFinanceTurn) => addLocalFinance(turn), privacyEpoch,
    financialAi, newFinancialAi, prepareResearchDraft, researchBusy, appActions, appSources, appPhase: inflight.current?.appPhase, appResumeIds, resumeAppResult, canResumeAppResult,
    plugin, selectPlugin, resumeTool,
    recommendations: status?.recommendations_version === 1 ? recommendations : {}, recommendationCoverage, recommendationBusy, recommendationError,
    recommendationCursor: status?.recommendations_version === 1 ? recommendationCursor : null, recommendationHistoryError: status?.recommendations_version === 1 && recommendationHistoryError, loadRecommendations,
    pendingRecommendation: status?.recommendations_version === 1 ? pendingRecommendation : null, selectRecommendation, recommendationQuestion,
    canContinueRecommendation: canContinueRecommendation(items.find(item => item.id === pendingRecommendation?.targetConversationId)),
    openRecommendationSource: () => { void openRecommendationSource(); },
    aiConsentOpen, confirmAiSharing, cancelAiSharing,
  };
}
export type ChatController = ReturnType<typeof useChat>;
