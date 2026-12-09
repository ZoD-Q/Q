import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { setImmediate as tick } from 'node:timers/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import makeQr from 'qrcode-generator';
import ts from 'typescript';
import * as workbench from '../api-workbench/core.ts';

const resolver = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.endsWith('/membership/core.ts') && specifier === '../api-workbench/core') {
    return next(`${specifier}.ts`, context);
  }
  return next(specifier, context);
} });
const membership = await import('./core.ts');
resolver.deregister();

const source = ts.transpileModule(readFileSync(new URL('./sheet.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const plan = { id: 'month', sku_id: 'fixture-month', display_name: '月卡', amount_minor: 1200,
  duration_days: 0, duration_months: 1 };
const status = { enabled: true, active: false, expires_at: null, plans: [plan], weekly_available: true,
  checkout_available: true, free_turn_limit: 10, remaining_free_turns: 10, pending_order: null };
const order = () => ({ id: '11111111-1111-4111-8111-111111111111', sku_id: plan.sku_id, plan_id: plan.id,
  state: 'pending', amount_minor: plan.amount_minor, checkout_expires_at: new Date(Date.now() + 60_000).toISOString(),
  purchase_url: 'alipays://platformapi/startapp?appId=123&page=opaque',
  purchase_qr_code: 'https://mobilecodec.alipay.com/show.htm?code=fixture' });

function sheet({ platform = 'android', androidAlipayCheckout = true, reply = order, open = async () => {} } = {}) {
  const slots = [], posts = [], opened = [], refreshes = [];
  let cursor = 0;
  const jsx = (type, props) => ({ type, props });
  const imports = {
    react: {
      useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = initial;
        return [slots[index], value => { slots[index] = value; }]; },
      useRef(initial) { return slots[cursor++] ??= { current: initial }; },
      useMemo(make) { return make(); },
      useEffect(effect, deps) {
        const index = cursor++;
        const previous = slots[index];
        if (previous && deps.every((part, i) => part === previous.deps[i])) return;
        previous?.cleanup?.();
        slots[index] = { deps, cleanup: effect() };
      },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { AppState: { currentState: 'active' }, Image: 'Image', Platform: { OS: platform }, View: 'View',
      Linking: { openURL: async url => { opened.push(url); await open(url); } } },
    'expo-constants': { expoConfig: { extra: { androidAlipayCheckout } } },
    'expo/fetch': { fetch: async (url, request) => {
      assert.equal(url, 'https://fixture.invalid/v1/membership/orders');
      assert.equal(request.method, 'POST');
      posts.push(JSON.parse(request.body));
      return Response.json(await reply());
    } },
    'lucide-react-native': { Check: 'Check' },
    'qrcode-generator': makeQr,
    '../../services/api': { API_URL: 'https://fixture.invalid' },
    '../api-workbench/core': workbench,
    '../design': { Action: 'Action', Row: 'Row', Sheet: 'Sheet', Type: 'Type',
      useDesign: () => ({ locale: 'zh', colors: {}, text: zh => zh }) },
    './core': membership,
  };
  const module = { exports: {} };
  runInNewContext(source, { module, exports: module.exports, require: name => imports[name], AbortController,
    setTimeout: (callback, delay) => setTimeout(callback, delay).unref(), clearTimeout });
  const nodes = value => Array.isArray(value) ? value.flatMap(nodes)
    : value && typeof value === 'object' ? [value, ...nodes(value.props?.children)] : [];
  const render = props => {
    cursor = 0;
    return nodes(module.exports.MembershipSheet({ visible: true, token: 'fixture-token', status,
      active: false, statusError: false, onRefresh: () => refreshes.push(true), onClose: () => {}, ...props }));
  };
  return { render, posts, opened, refreshes, unmount: () => slots.forEach(slot => slot?.cleanup?.()) };
}

const action = (nodes, label) => nodes.find(node => node.type === 'Action' && node.props.label === label)?.props;

test('direct Android creates one checkout on tap and opens the exact URL returned by the API', async t => {
  const checkout = order();
  const view = sheet({ reply: () => checkout });
  t.after(view.unmount);
  const buy = action(view.render(), '支付宝开通 ¥12.00');
  buy.onPress();
  buy.onPress();
  await tick();
  assert.deepEqual(view.posts, [{ sku_id: plan.sku_id }]);
  assert.deepEqual(view.opened, [checkout.purchase_url]);
  assert.equal(view.refreshes.length, 1);
  const pending = view.render();
  assert.ok(action(pending, '打开支付宝付款'));
  assert.ok(action(pending, '刷新支付状态'));
  assert.equal(action(pending, '支付宝开通 ¥12.00'), undefined);
});

test('Android shows a scan fallback when Alipay cannot open and retries the same checkout', async t => {
  const checkout = order();
  const view = sheet({ reply: () => checkout, open: async () => { throw Error('No Alipay handler'); } });
  t.after(view.unmount);
  action(view.render(), '支付宝开通 ¥12.00').onPress();
  await tick();
  const pending = view.render();
  assert.ok(pending.some(node => node.type === 'Type' && /未能打开支付宝/.test(node.props.children)));
  assert.ok(pending.some(node => node.type === 'Image' && node.props.accessibilityLabel === '支付宝购买二维码'));
  action(pending, '打开支付宝付款').onPress();
  await tick();
  assert.equal(view.posts.length, 1);
  assert.deepEqual(view.opened, [checkout.purchase_url, checkout.purchase_url]);
});

test('Android recovers an existing checkout and respects expiration and unmount', async t => {
  const expired = { ...order(), checkout_expires_at: new Date(0).toISOString() };
  const recovery = { ...expired, checkout_expires_at: null, purchase_url: null, purchase_qr_code: null };
  const view = sheet({ reply: () => expired });
  t.after(view.unmount);
  action(view.render({ status: { ...status, plans: [], pending_order: recovery } }), '恢复购买入口').onPress();
  await tick();
  assert.deepEqual(view.posts, [{ sku_id: recovery.sku_id }]);
  assert.deepEqual(view.opened, []);

  let finish;
  const closing = sheet({ reply: () => new Promise(resolve => { finish = resolve; }) });
  action(closing.render(), '支付宝开通 ¥12.00').onPress();
  closing.unmount();
  finish(order());
  await tick();
  assert.deepEqual(closing.opened, []);
});

test('web displays its scan code and store Android and iOS expose no Alipay purchase action', async t => {
  const web = sheet({ platform: 'web', androidAlipayCheckout: false });
  t.after(web.unmount);
  action(web.render(), '支付宝开通 ¥12.00').onPress();
  await tick();
  assert.deepEqual(web.opened, []);
  const ready = web.render();
  assert.ok(ready.some(node => node.type === 'Image' && node.props.accessibilityLabel === '支付宝购买二维码'));
  assert.ok(action(ready, '打开支付宝付款'));
  for (const constraints of [{ platform: 'android', androidAlipayCheckout: false }, { platform: 'ios' }]) {
    const store = sheet(constraints);
    t.after(store.unmount);
    assert.equal(action(store.render(), '支付宝开通 ¥12.00'), undefined);
    const pending = store.render({ status: { ...status, pending_order: order() } });
    assert.equal(action(pending, '打开支付宝付款'), undefined);
    assert.ok(!pending.some(node => node.type === 'Image'));
  }
});
