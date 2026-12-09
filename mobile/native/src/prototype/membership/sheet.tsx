import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Image, Linking, Platform, View } from 'react-native';
import Constants from 'expo-constants';
import { fetch as expoFetch } from 'expo/fetch';
import { Check } from 'lucide-react-native';
import makeQr from 'qrcode-generator';
import { API_URL } from '../../services/api';
import { WorkbenchError, workbenchRequest } from '../api-workbench/core';
import { Action, Row, Sheet, Type, useDesign } from '../design';
import { decodeMembershipOrder, type MembershipOrder, type MembershipStatus } from './core';

const periods = {
  week: ['一周', '1 week'],
  month: ['1 个月', '1 month'],
  quarter: ['3 个月', '3 months'],
  year: ['1 年', '1 year'],
} as const;

export function MembershipSheet({ visible, token, status, statusError, active, onRefresh, onClose }: {
  visible: boolean;
  token: string;
  status: MembershipStatus | null;
  statusError: boolean;
  active: boolean;
  onRefresh: () => void;
  onClose: () => void;
}) {
  const { colors, text, locale } = useDesign();
  const [selection, setSelection] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [expiredOrder, setExpiredOrder] = useState<string | null>(null);
  const [failedHandoff, setFailedHandoff] = useState<string | null>(null);
  const [createdCheckout, setCreatedCheckout] = useState<{ order: MembershipOrder; status: MembershipStatus | null; token: string } | null>(null);
  const post = useRef<AbortController | null>(null);
  // Use the POST result while the same account waits for a fresh status read.
  const pending = createdCheckout?.status === status && createdCheckout.token === token
    ? createdCheckout.order : status?.pending_order;
  const available = status?.checkout_available === true;
  const web = Platform.OS === 'web';
  const androidCheckout = Platform.OS === 'android' && Constants.expoConfig?.extra?.androidAlipayCheckout === true;
  const canCheckout = web || androidCheckout;
  const options = status?.plans.filter(plan => plan.id !== 'week' || status.weekly_available);
  const selected = options?.find(plan => plan.sku_id === selection) ?? options?.[0];
  const pendingId = pending?.id;
  const expiresAt = pending?.checkout_expires_at;
  const purchaseUrl = expiredOrder === pendingId ? null : pending?.purchase_url;
  const handoffFailed = canCheckout && Boolean(purchaseUrl) && failedHandoff === pendingId;
  const qrPayload = purchaseUrl && (web || handoffFailed) ? pending?.purchase_qr_code : null;
  const qr = useMemo(() => {
    if (!qrPayload) return null;
    const code = makeQr(0, 'M');
    code.addData(qrPayload);
    code.make();
    return code.createDataURL(5, 20);
  }, [qrPayload]);
  const money = (amountMinor: number) => `¥${(amountMinor / 100).toFixed(2)}`;
  const label = (copy: readonly [string, string]) => text(copy[0], copy[1]);

  useEffect(() => () => post.current?.abort(), [token]);
  useEffect(() => {
    if (!pendingId || !expiresAt) return;
    const delay = Math.max(0, Date.parse(expiresAt) - Date.now());
    const timer = setTimeout(() => setExpiredOrder(pendingId), delay);
    return () => clearTimeout(timer);
  }, [expiresAt, pendingId]);

  const checkout = async (order: MembershipOrder, signal?: AbortSignal) => {
    const { id, purchase_url: url, checkout_expires_at: expiry } = order;
    if (!canCheckout || active || !url || !expiry || signal?.aborted) return;
    if (Date.parse(expiry) <= Date.now()) {
      setExpiredOrder(id);
      return;
    }
    setError('');
    setFailedHandoff(null);
    try {
      await Linking.openURL(url);
    } catch {
      if (!signal?.aborted) setFailedHandoff(id);
    }
  };

  const create = async (skuId: string) => {
    if (!canCheckout || !available || post.current || active) return;
    const controller = new AbortController();
    post.current = controller;
    setBusy(true);
    setError('');
    try {
      const order = await workbenchRequest({ baseUrl: API_URL, path: '/v1/membership/orders', token, method: 'POST',
        body: { sku_id: skuId }, decode: decodeMembershipOrder, signal: controller.signal, transport: expoFetch });
      if (controller.signal.aborted || order.state !== 'pending') return;
      setCreatedCheckout({ order, status, token });
      if (androidCheckout && AppState.currentState === 'active') await checkout(order, controller.signal);
    } catch (failure) {
      if (!controller.signal.aborted) {
        const code = failure instanceof WorkbenchError ? failure.code : '';
        setError(code === 'MEMBERSHIP_TRIAL_USED'
          ? text('这个账号已使用一周体验。', 'This account has used the one-week trial.')
          : text('购买入口暂未确认，请刷新后重试。', 'Checkout is unconfirmed. Refresh and try again.'));
      }
    } finally {
      if (post.current === controller) {
        post.current = null;
        setBusy(false);
      }
      if (!controller.signal.aborted) onRefresh();
    }
  };

  return (
    <Sheet visible={visible} title={text('小Q会员', 'Q membership')} onClose={onClose}>
      <View style={{ gap: 12 }}>
        {active && status?.expires_at ? <>
          <Type weight="600">{text('会员已开通', 'Membership active')}</Type>
          <Type muted>{text('有效期至', 'Expires')} {new Date(status.expires_at).toLocaleString(locale === 'zh' ? 'zh-CN' : 'en', {
            dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai',
          })} {text('北京时间', 'China Standard Time')}</Type>
          <Action label={text('继续聊天', 'Continue chatting')} onPress={onClose} />
        </> : <>
          <Type muted>{text('不限次数继续原对话，解锁 Pro、研究、插件及小Q的其他功能。', 'Continue your conversations without a message cap and unlock Pro, research, plugins, and more.')}</Type>
          {pending ? <>
            <Type weight="600">{label(periods[pending.plan_id])} · {money(pending.amount_minor)}</Type>
            {handoffFailed ? <Type size={13} color={colors.danger}>{web
              ? text('未能打开支付宝。', 'Could not open Alipay.')
              : text('未能打开支付宝。请确认已安装支付宝，再试一次。', 'Could not open Alipay. Make sure it is installed and try again.')}</Type> : null}
            {qr ? <>
              <Type muted>{androidCheckout
                ? text('也可以用另一台设备的支付宝扫码付款。', 'You can also scan the code with Alipay on another device.')
                : text('用支付宝扫一扫付款。', 'Scan with Alipay to pay.')}</Type>
              <Image source={{ uri: qr }} style={{ width: 184, height: 184, alignSelf: 'center' }}
                accessible accessibilityLabel={text('支付宝购买二维码', 'Alipay checkout QR code')} />
            </> : null}
            {canCheckout && purchaseUrl ? <Action label={text('打开支付宝付款', 'Pay with Alipay')} disabled={busy}
              onPress={() => { void checkout(pending).finally(onRefresh); }} /> : null}
            {!purchaseUrl ? <Type muted>{text('正在确认购买入口或会员状态。', 'Checking the checkout or membership status.')}</Type> : null}
            {canCheckout && available && pending.checkout_expires_at === null ? (
              <Action label={text('恢复购买入口', 'Recover checkout')} disabled={busy}
                onPress={() => { void create(pending.sku_id); }} />
            ) : null}
            <Action label={text('刷新支付状态', 'Refresh payment status')} kind="secondary" onPress={onRefresh} />
          </> : status ? <>
            <View>
              {status.plans.map((plan, index) => {
                const claimed = plan.id === 'week' && !status.weekly_available;
                return <Row key={plan.sku_id} title={plan.display_name}
                  subtitle={claimed ? text('本账号已体验', 'Trial already used') : label(periods[plan.id])}
                  right={<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Type weight="600">{money(plan.amount_minor)}</Type>
                    {selected?.sku_id === plan.sku_id ? <Check size={18} color={colors.accent} /> : null}
                  </View>}
                  onPress={busy || claimed ? undefined : () => setSelection(plan.sku_id)}
                  last={index === status.plans.length - 1} />;
              })}
            </View>
            {canCheckout && available && selected ? <Action label={busy ? text('正在获取购买入口', 'Creating checkout') : text(
              `支付宝开通 ${money(selected.amount_minor)}`, `Open with Alipay ${money(selected.amount_minor)}`,
            )} disabled={busy} onPress={() => { void create(selected.sku_id); }} /> : null}
            {canCheckout && !available ? <Type muted size={13}>{text('支付宝收款暂不可用。', 'Alipay checkout is currently unavailable.')}</Type> : null}
          </> : <Type muted>{statusError ? text('暂未取到会员状态。', 'Membership status is unavailable.') : text('正在查询会员状态…', 'Checking membership…')}</Type>}
          {statusError && !pending ? <Action label={text('刷新会员状态', 'Refresh membership')} kind="secondary" onPress={onRefresh} /> : null}
          {error ? <Type size={13} color={colors.danger}>{error}</Type> : null}
        </>}
      </View>
    </Sheet>
  );
}
