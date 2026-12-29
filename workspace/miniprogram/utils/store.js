'use strict';
// 内存全局状态（模拟 wx storage / 全局购物车缓存）
let state = null;
function defaultState() {
  return {
    cart: [
      { id: 'g1', title: '有机牛奶 250ml*12', priceCents: 4500, qty: 1, checked: true },
      { id: 'g2', title: '全麦吐司', priceCents: 1850, qty: 2, checked: true },
      { id: 'g3', title: '鸡蛋 30 枚', priceCents: 3200, qty: 1, checked: false }
    ],
    coupons: [
      { id: 'c50', type: 'full', thresholdCents: 10000, offCents: 2000, used: false },
      { id: 'c20', type: 'full', thresholdCents: 5000, offCents: 500, used: false },
      { id: 'cUsed', type: 'full', thresholdCents: 1000, offCents: 500, used: true }
    ]
  };
}
function ensure() {
  if (!state) state = defaultState();
  return state;
}
function resetStore(custom) {
  state = custom || defaultState();
}
function getCart() {
  return ensure().cart.map((x) => Object.assign({}, x));
}
function getSelectedItems() {
  return ensure().cart.filter((x) => x.checked).map((x) => Object.assign({}, x));
}
function getAvailableCoupons() {
  return ensure().coupons.filter((c) => !c.used).map((c) => Object.assign({}, c));
}
function getCoupons() {
  return ensure().coupons.map((c) => Object.assign({}, c));
}
function markCouponUsed(couponId) {
  const c = ensure().coupons.find((x) => x.id === couponId);
  if (c) c.used = true;
}
function removePurchasedItems(ids) {
  const set = new Set(ids);
  state.cart = ensure().cart.filter((x) => !set.has(x.id));
}
module.exports = {
  resetStore, getCart, getSelectedItems, getAvailableCoupons,
  getCoupons, markCouponUsed, removePurchasedItems
};
