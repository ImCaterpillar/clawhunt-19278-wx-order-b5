'use strict';
// 独立验收测试集：覆盖金额/优惠/配送纯函数、列表分页与乱序竞态、下拉刷新、结算防重与失败恢复、跨页状态一致性
const path = require('path');
const assert = require('assert');
const { MiniProgramSim, sleep } = require('./wx_simulator');

const ORDER_LIST = 'miniprogram/pages/orderList/orderList.js';
const CHECKOUT = 'miniprogram/pages/checkout/checkout.js';

function makeOrders(total) {
  const arr = [];
  for (let i = 1; i <= total; i++) arr.push({ id: 'o' + i, status: i % 2 ? 'pending' : 'paid' });
  return arr;
}
function standardRoutes(all) {
  return [
    {
      match: '/api/orders',
      reply(req) {
        if (req.method === 'POST') return { orderId: 'ORD-' + (1000 + req.data.itemIds.join('').length) };
        let list = all.filter((o) => !req.data.status || o.status === req.data.status);
        const p = req.data.page, ps = req.data.pageSize;
        return { list: list.slice((p - 1) * ps, p * ps), total: list.length, page: p };
      }
    }
  ];
}

const tests = [
  ['T01 满减门槛与折扣金额计算（不足门槛不减）', async (dir) => {
    const { calculateOrder } = require(path.join(dir, 'miniprogram/utils/cartCalc.js'));
    const items = [{ id: 'a', priceCents: 2000, qty: 2 }]; // 4000
    const c = calculateOrder(items, { thresholdCents: 5000, offCents: 1000 }, 'express');
    assert.strictEqual(c.discountCents, 0, '未达门槛不应优惠');
    assert.strictEqual(c.couponApplied, false);
    assert.strictEqual(c.payableCents, 4600); // 4000 + 600 运费
    const ok = calculateOrder(items, { thresholdCents: 4000, offCents: 1000 }, 'express');
    assert.strictEqual(ok.discountCents, 1000);
    assert.strictEqual(ok.couponApplied, true);
  }],
  ['T02 自提免配送费 & 折后满99免邮', async (dir) => {
    const { calculateOrder } = require(path.join(dir, 'miniprogram/utils/cartCalc.js'));
    const selfPick = calculateOrder([{ id: 'a', priceCents: 2000, qty: 1 }], null, 'pickup');
    assert.strictEqual(selfPick.deliveryCents, 0, '自提不应收配送费');
    assert.strictEqual(selfPick.payableCents, 2000);
    const coupon = { thresholdCents: 1000, offCents: 1500 };
    // 商品原价 10500，减 1500 后 9000 (<9900) 应收运费 600 -> 9600
    const c = calculateOrder([{ id: 'a', priceCents: 10500, qty: 1 }], coupon, 'express');
    assert.strictEqual(c.discountCents, 1500);
    assert.strictEqual(c.deliveryCents, 600);
    assert.strictEqual(c.payableCents, 9600);
    // 边界恰好 9900 免邮
    const edge = calculateOrder([{ id: 'a', priceCents: 9900, qty: 1 }], null, 'express');
    assert.strictEqual(edge.deliveryCents, 0);
  }],
  ['T03 已使用优惠券不在可用列表，提交用券后核销', async (dir) => {
    const sim = new MiniProgramSim(dir, { routes: standardRoutes(makeOrders(10)) });
    const store = require(path.join(dir, 'miniprogram/utils/store.js'));
    store.resetStore();
    const page = sim.loadPage(CHECKOUT);
    page.onLoad();
    assert(page.data.coupons.every((c) => !c.used));
    page.selectCoupon({ currentTarget: { dataset: { id: 'c20' } } });
    await sleep(5);
    // 勾选商品默认 4500+1850*2=8200，c20 门槛5000 满足
    assert.strictEqual(page.data.summary.discountCents, 500);
    const r = await page.submitOrder();
    assert.strictEqual(r.ok, true);
    assert(store.getCoupons().find((c) => c.id === 'c20').used === true, '券应被核销');
    assert(store.getCart().find((x) => x.id === 'g1') === undefined, '已购勾选商品应移除');
    assert(store.getCart().find((x) => x.id === 'g3'), '未勾选商品应保留');
  }],
  ['T04 提交成功后状态同步且优惠券不可二次使用', async (dir) => {
    const sim = new MiniProgramSim(dir, { routes: standardRoutes(makeOrders(5)) });
    const store = require(path.join(dir, 'miniprogram/utils/store.js'));
    store.resetStore();
    const p = sim.loadPage(CHECKOUT);
    p.onLoad();
    p.selectCoupon({ currentTarget: { dataset: { id: 'c20' } } });
    await sleep(5);
    await p.submitOrder();
    const p2 = sim.loadPage(CHECKOUT);
    p2.onLoad();
    assert(!p2.data.coupons.find((c) => c.id === 'c20'));
  }],
  ['T05 订单列表分页累加、无重复且 page 递增', async (dir) => {
    const all = makeOrders(8);
    const sim = new MiniProgramSim(dir, { delay: () => 2, routes: standardRoutes(all) });
    const page = sim.loadPage(ORDER_LIST);
    await page.onLoad();
    assert.strictEqual(page.data.orders.length, 3);
    assert.strictEqual(page.data.hasMore, true);
    await page.loadMore();
    await page.loadMore();
    assert.strictEqual(page.data.page, 3);
    assert.deepStrictEqual(page.data.orders.map((o) => o.id), ['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7', 'o8']);
    assert.strictEqual(page.data.hasMore, false);
    await page.loadMore();
    assert.strictEqual(page.data.orders.length, 8, 'hasMore=false 不应继续请求');
  }],
  ['T06 快速切换 Tab 慢旧响应不得覆盖新 Tab（竞态）', async (dir) => {
    const all = makeOrders(6);
    let idx = 0;
    const delays = [60, 5, 5, 5];
    const sim = new MiniProgramSim(dir, {
      delay: () => delays[idx++ % delays.length],
      routes: standardRoutes(all)
    });
    const page = sim.loadPage(ORDER_LIST);
    const first = page.onLoad(); // tab=all 慢请求 60ms
    await sleep(2);
    page.switchTab({ currentTarget: { dataset: { tab: 'paid' } } }); // 快请求 5ms
    await sleep(100);
    await first;
    assert.strictEqual(page.data.tab, 'paid');
    assert(page.data.orders.length > 0 && page.data.orders.every((o) => o.status === 'paid'), '旧 all 响应覆盖了新 Tab');
  }],
  ['T07 切换 Tab 立即清空旧列表并正确映射 status 参数', async (dir) => {
    const all = makeOrders(6);
    const sim = new MiniProgramSim(dir, { delay: () => 2, routes: standardRoutes(all) });
    const page = sim.loadPage(ORDER_LIST);
    await page.onLoad();
    const p = page.switchTab({ currentTarget: { dataset: { tab: 'pending' } } });
    assert.strictEqual(page.data.orders.length, 0, '切换 Tab 后旧列表应立即清空');
    await p;
    assert(page.data.orders.every((o) => o.status === 'pending'));
    const statusReqs = sim.requests.map((r) => r.data.status);
    assert.deepStrictEqual(statusReqs, ['', 'pending']);
  }],
  ['T08 下拉刷新重置分页并恢复 refreshing=false', async (dir) => {
    const all = makeOrders(8);
    const sim = new MiniProgramSim(dir, { delay: () => 2, routes: standardRoutes(all) });
    const page = sim.loadPage(ORDER_LIST);
    await page.onLoad();
    await page.loadMore();
    await page.refresh();
    assert.strictEqual(page.data.page, 1);
    assert.deepStrictEqual(page.data.orders.map((o) => o.id), ['o1', 'o2', 'o3']);
    assert.strictEqual(page.data.refreshing, false);
    assert.strictEqual(sim._stoppedPull, true);
  }],
  ['T09 列表加载失败展示错误且不破坏旧数据，重试可恢复', async (dir) => {
    const all = makeOrders(8);
    let shouldFail = false;
    const sim = new MiniProgramSim(dir, {
      delay: () => 2,
      routes: [{ match: '/api/orders', reply(req) {
        if (shouldFail) throw new Error('boom');
        let list = all.filter((o) => !req.data.status || o.status === req.data.status);
        return { list: list.slice(0, 3), total: list.length };
      } }]
    });
    const page = sim.loadPage(ORDER_LIST);
    await page.onLoad();
    shouldFail = true;
    await page.loadMore();
    assert(page.data.errorMsg.length > 0);
    assert(page.data.orders.length === 3);
    shouldFail = false;
    await page.retryLoad();
    assert.strictEqual(page.data.errorMsg, '');
  }],
  ['T10 结算按钮连点防重入：网络在途只提交一笔', async (dir) => {
    let postCount = 0;
    const sim = new MiniProgramSim(dir, {
      delay: (req) => (req.method === 'POST' ? 40 : 2),
      routes: [{ match: '/api/orders', reply(req) {
        if (req.method === 'POST') { postCount++; return { orderId: 'A1' }; }
        return { list: [], total: 0 };
      } }]
    });
    const store = require(path.join(dir, 'miniprogram/utils/store.js'));
    store.resetStore();
    const p = sim.loadPage(CHECKOUT);
    p.onLoad();
    const [r1, r2, r3] = await Promise.all([p.submitOrder(), p.submitOrder(), p.submitOrder()]);
    assert.strictEqual(postCount, 1, '连点产生了 ' + postCount + ' 笔重复订单');
    assert.strictEqual(r1.ok, true);
    assert(r2 && r2.ok === false && r3 && r3.ok === false, '重复点击应返回拒绝结果');
  }],
  ['T11 提交失败释放防重锁、保留购物车与优惠券可重试', async (dir) => {
    let failNext = true;
    const sim = new MiniProgramSim(dir, {
      delay: (req) => (req.method === 'POST' ? 10 : 2),
      routes: [{ match: '/api/orders', reply(req) {
        if (req.method === 'POST' && failNext) return { __status: 500, __body: { msg: '库存不足' } };
        return { orderId: 'RETRY-1' };
      } }]
    });
    const store = require(path.join(dir, 'miniprogram/utils/store.js'));
    store.resetStore();
    const p = sim.loadPage(CHECKOUT);
    p.onLoad();
    p.selectCoupon({ currentTarget: { dataset: { id: 'c20' } } });
    await sleep(5);
    const r1 = await p.submitOrder();
    assert.strictEqual(r1.ok, false);
    assert.strictEqual(p.data.submitting, false);
    assert(p.data.errorMsg);
    assert.strictEqual(store.getCart().length, 3, '提交失败后购物车不应被扣减');
    assert(store.getCoupons().find((c) => c.id === 'c20').used === false, '失败不应核销券');
    failNext = false;
    const r2 = await p.submitOrder();
    assert.strictEqual(r2.ok, true);
    assert(store.getCart().length === 1, '失败重试成功后仅移除已购商品');
  }],
  ['T12 空勾选购物车提交拦截', async (dir) => {
    let postCount = 0;
    const sim = new MiniProgramSim(dir, {
      delay: () => 2,
      routes: [{ match: '/api/orders', reply(req) {
        if (req.method === 'POST') { postCount++; return { orderId: 'X' }; }
        return { list: [], total: 0 };
      } }]
    });
    const store = require(path.join(dir, 'miniprogram/utils/store.js'));
    const st = store.resetStore;
    store.resetStore({
      cart: [{ id: 'z1', title: '仅未选', priceCents: 1000, qty: 1, checked: false }],
      coupons: []
    });
    const p = sim.loadPage(CHECKOUT);
    p.onLoad();
    const r = await p.submitOrder();
    assert.strictEqual(postCount, 0, '空结算项禁止发 POST');
    assert.strictEqual(r.ok, false);
    assert(p.data.errorMsg.length > 0);
  }],
  ['T13 结算页切换配送方式实时联动金额与跨页面订单同步', async (dir) => {
    const all = makeOrders(6);
    const sim = new MiniProgramSim(dir, { delay: () => 2, routes: standardRoutes(all) });
    const store = require(path.join(dir, 'miniprogram/utils/store.js'));
    store.resetStore();
    const p = sim.loadPage(CHECKOUT);
    p.onLoad();
    assert.strictEqual(p.data.summary.payableCents, 8800); // 8200 + 600
    p.switchDelivery({ currentTarget: { dataset: { type: 'pickup' } } });
    assert.strictEqual(p.data.summary.deliveryCents, 0);
    assert.strictEqual(p.data.summary.payableCents, 8200);
    const lp = sim.loadPage(ORDER_LIST);
    await lp.onLoad();
    assert.strictEqual(lp.data.orders.length, 3, '订单列表跨模块加载保持回归正常');
  }]
];

async function runAll(workspaceDir) {
  const results = [];
  for (const [name, fn] of tests) {
    try {
      await fn(path.resolve(workspaceDir));
      results.push({ name, ok: true });
      console.log('PASS ' + name);
    } catch (e) {
      results.push({ name, ok: false, err: e.message });
      console.log('FAIL ' + name + ' -> ' + e.message);
    }
  }
  const passed = results.filter((r) => r.ok).length;
  console.log(`SUMMARY ${passed}/${results.length} passed`);
  return passed === results.length;
}
module.exports = { runAll, tests };
