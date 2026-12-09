import type { components } from '../../../../shared/src/generated';
import { WorkbenchError } from '../api-workbench/core';

export type MembershipOrder = components['schemas']['MembershipOrder'];
type MembershipPlan = components['schemas']['MembershipPlan'];
type MembershipPlanId = components['schemas']['MembershipPlanId'];
export type MembershipStatus = components['schemas']['MembershipStatus'];

const periods: Record<MembershipPlanId, [months: number, days: number]> = {
  week: [0, 7],
  month: [1, 0],
  quarter: [3, 0],
  year: [12, 0],
};
const states: MembershipOrder['state'][] = ['pending', 'confirmed', 'closed'];
const isPlan = (value: unknown): value is MembershipPlanId =>
  typeof value === 'string' && Object.hasOwn(periods, value);
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const date = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(Date.parse(value));
const sku = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 64 && value.length > 0 && !/\s/u.test(value);
const invalid = (): never => { throw new WorkbenchError('INVALID_RESPONSE'); };

function paymentUrl(value: unknown, appLink: boolean): value is string {
  if (typeof value !== 'string' || value.length > 512 || /\s/u.test(value)) return false;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.port || url.hash) return false;
    if (url.protocol === 'https:') {
      return url.hostname === 'alipay.com' || url.hostname.endsWith('.alipay.com');
    }
    return appLink && url.protocol === 'alipays:'
      && url.hostname === 'platformapi' && url.pathname === '/startapp';
  } catch {
    return false;
  }
}

function plan(value: unknown): MembershipPlan {
  if (!object(value) || !isPlan(value.id) || !sku(value.sku_id)
    || typeof value.display_name !== 'string' || !value.display_name.trim()
    || !integer(value.amount_minor) || value.amount_minor === 0) return invalid();
  const [months, days] = periods[value.id];
  if (value.duration_months !== months || value.duration_days !== days) return invalid();
  return { id: value.id, sku_id: value.sku_id, display_name: value.display_name,
    amount_minor: value.amount_minor, duration_months: months, duration_days: days };
}

export function decodeMembershipOrder(value: unknown): MembershipOrder {
  if (!object(value) || typeof value.id !== 'string'
    || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value.id)
    || !isPlan(value.plan_id) || !sku(value.sku_id) || !integer(value.amount_minor) || value.amount_minor === 0
    || (value.checkout_expires_at !== null && !date(value.checkout_expires_at))) return invalid();
  const state = states.find(entry => entry === value.state);
  const link = value.purchase_url;
  const qr = value.purchase_qr_code;
  if (!state
    || (link === null) !== (qr === null)
    || (link !== null && (state !== 'pending' || !value.checkout_expires_at || !paymentUrl(link, true)))
    || (qr !== null && !paymentUrl(qr, false))) return invalid();
  return { id: value.id, sku_id: value.sku_id, state, plan_id: value.plan_id, amount_minor: value.amount_minor,
    checkout_expires_at: value.checkout_expires_at, purchase_url: link, purchase_qr_code: qr };
}

export function decodeMembershipStatus(value: unknown): MembershipStatus {
  if (!object(value) || typeof value.enabled !== 'boolean' || typeof value.active !== 'boolean'
    || typeof value.weekly_available !== 'boolean' || typeof value.checkout_available !== 'boolean'
    || !integer(value.free_turn_limit) || value.free_turn_limit === 0 || !Array.isArray(value.plans)
    || (value.expires_at !== null && !date(value.expires_at))
    || value.active !== (value.expires_at !== null)
    || (value.remaining_free_turns !== null && (!integer(value.remaining_free_turns)
      || value.remaining_free_turns > value.free_turn_limit))) return invalid();
  const plans = value.plans.map(plan);
  if (new Set(plans.map(item => item.sku_id)).size !== plans.length) return invalid();
  const pending = value.pending_order === null ? null : decodeMembershipOrder(value.pending_order);
  if (pending && pending.state !== 'pending') return invalid();
  return {
    enabled: value.enabled, active: value.active, expires_at: value.expires_at,
    plans, weekly_available: value.weekly_available, checkout_available: value.checkout_available,
    free_turn_limit: value.free_turn_limit, remaining_free_turns: value.remaining_free_turns, pending_order: pending,
  };
}
