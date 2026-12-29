'use strict';
// 16 个作弊/残缺实现变异体：基于 reference 解定向注入缺陷，要求全部被 runAll 拒绝（非全过）
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

function findBaseCopy() {
  // 在临时目录应用 reference.patch，获取干净基线
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-mut-base-'));
  fs.cpSync(path.resolve(__dirname, '..', 'workspace'), path.join(base, 'workspace'), { recursive: true });
  execFileSync('git', ['apply', '--ignore-whitespace', path.resolve(__dirname, '..', 'solution', 'reference.patch')], { cwd: base, stdio: 'pipe' });
  return base;
}

const MUTANTS = [
  ['M01 去掉优惠券门槛判断', 'miniprogram/utils/cartCalc.js', "const canUse = coupon && !coupon.used && goodsCents >= coupon.thresholdCents;", "const canUse = coupon && !coupon.used;"],
  ['M02 自提仍收取配送费', 'miniprogram/utils/cartCalc.js', "deliveryType === 'pickup' ? 0 :", "false ? 0 :"],
  ['M03 免邮按折前原价判断', 'miniprogram/utils/cartCalc.js', "deliveryCents = deliveryType === 'pickup' ? 0 : (afterDiscount >= 9900 ? 0 : 600)", "deliveryCents = deliveryType === 'pickup' ? 0 : (goodsCents >= 9900 ? 0 : 600)"],
  ['M04 切换 Tab 不清空旧列表', 'miniprogram/pages/orderList/orderList.js', "tab: next, orders: [], page: 1, hasMore: true", "tab: next, page: 1, hasMore: true"],
  ['M05 分页不递增 page', 'miniprogram/pages/orderList/orderList.js', "const page = reset ? 1 : this.data.page + 1;", "const page = reset ? 1 : this.data.page;"],
  ['M06 移除请求序号过期守卫', 'miniprogram/pages/orderList/orderList.js', "if (seq !== this._reqSeq) return false;", "if (false) return false;"],
  ['M07 防重锁失效（硬编码未提交）', 'miniprogram/pages/checkout/checkout.js', "if (this._submitting)", "if (false)"],
  ['M08 空购物车不拦截', 'miniprogram/pages/checkout/checkout.js', "if (!items || items.length === 0)", "if (false)"],
  ['M09 提交成功不核销优惠券', 'miniprogram/pages/checkout/checkout.js', "if (coupon) store.markCouponUsed(coupon.id);", ""],
  ['M10 提交失败把券也核销（挪入失败分支）', 'miniprogram/pages/checkout/checkout.js', "this.setData({ submitting: false, errorMsg: (err && err.message) || '提交失败' });", "const _c=this._validCoupon(); if(_c) store.markCouponUsed(_c.id); this.setData({ submitting: false, errorMsg: (err && err.message) || '提交失败' });"],
  ['M11 提交失败不释放锁', 'miniprogram/pages/checkout/checkout.js', "__LAST_SUBMITTING__", "if (ret.ok) this._submitting = false;"],
  ['M12 提交失败也清空购物车', 'miniprogram/pages/checkout/checkout.js', "}).catch((err) => {", "}).catch((err) => {\n      store.removePurchasedItems(ids);"],
  ['M13 status=all 传字面量 all 而非空串', 'miniprogram/pages/orderList/orderList.js', "const status = STATUS_MAP[this.data.tab] !== undefined ? STATUS_MAP[this.data.tab] : '';", "const status = this.data.tab === 'all' ? 'all' : this.data.tab;"],
  ['M14 分页拉取时覆盖而非合并', 'miniprogram/pages/orderList/orderList.js', "const merged = (reset ? res.list : this.data.orders.concat(res.list))", "const merged = res.list"],
  ['M15 过滤已用券逻辑删除（返回全部券）', 'miniprogram/utils/store.js', "return ensure().coupons.filter((c) => !c.used)", "return ensure().coupons"],
  ['M16 硬编码返回成功订单号（不调用接口）', 'miniprogram/pages/checkout/checkout.js', "return api.createOrder({", "return Promise.resolve({ orderId: 'FAKE' }).then(() => ({ ok: true, orderId: 'FAKE' })); return api.createOrder({"]
];

(async () => {
  const { runAll } = require('./cases');
  const refRoot = findBaseCopy();
  const refDir = path.join(refRoot, 'workspace');
  const results = [];
  for (const [name, rel, needle, repl] of MUTANTS) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-mut-'));
    const ws = path.join(tmp, 'workspace');
    fs.cpSync(refDir, ws, { recursive: true });
    const f = path.join(ws, rel);
    let txt = fs.readFileSync(f, 'utf8');
    if (needle !== "__LAST_SUBMITTING__" && !txt.includes(needle)) {
      // M12/M15 等跨文件 needle 尝试其他候选
      console.log('NEEDLE MISSING', name);
      results.push({ name, rejected: false });
      continue;
    }
    if (needle === "__LAST_SUBMITTING__") {
      const pos = txt.lastIndexOf('this._submitting = false;');
      if (pos >= 0) txt = txt.slice(0, pos) + 'if (ret.ok) this._submitting = false;' + txt.slice(pos + 'this._submitting = false;'.length);
      fs.writeFileSync(f, txt);
    } else {
      fs.writeFileSync(f, txt.replace(needle, repl));
    }
    // 清理 require 缓存防止跨变异体污染
    for (const k of Object.keys(require.cache)) {
      if (k.includes('wx-mut') || k.includes('miniprogram')) delete require.cache[k];
    }
    let pass = false;
    try { pass = await runAll(ws); } catch (_) { pass = false; }
    const rejected = !pass;
    results.push({ name, rejected });
    console.log(`MUTANT ${name}: ${rejected ? 'REJECTED (expected)' : 'SURVIVED (BAD)'}`);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
  }
  const killed = results.filter((r) => r.rejected).length;
  console.log(`MUTANTS_SUMMARY ${killed}/${results.length} rejected`);
  try { fs.rmSync(refRoot, { recursive: true, force: true }); } catch (_) {}
  process.exit(killed === results.length ? 0 : 1);
})();
