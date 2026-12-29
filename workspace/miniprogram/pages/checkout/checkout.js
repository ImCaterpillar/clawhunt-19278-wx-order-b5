'use strict';
const api = require('../../services/api');
const store = require('../../utils/store');
const { calculateOrder } = require('../../utils/cartCalc');

Page({
  data: {
    items: [],
    coupons: [],
    selectedCouponId: '',
    deliveryType: 'express',
    summary: { goodsCents: 0, discountCents: 0, deliveryCents: 0, payableCents: 0, couponApplied: false, count: 0 },
    submitting: false,
    errorMsg: '',
    lastOrderId: ''
  },
  onLoad() {
    this._submitting = false;
    this._loadSummary();
  },
  _loadSummary() {
    const items = store.getSelectedItems();
    const coupons = store.getAvailableCoupons();
    const selected = coupons.find((c) => c.id === this.data.selectedCouponId) || null;
    this.setData({
      items,
      coupons,
      summary: calculateOrder(items, selected, this.data.deliveryType)
    });
  },
  selectCoupon(e) {
    this.setData({ selectedCouponId: e.currentTarget.dataset.id }, () => this._loadSummary());
    if (!this.setData.isAsync) this._loadSummary();
  },
  switchDelivery(e) {
    const type = e.currentTarget.dataset.type;
    this.setData({ deliveryType: type });
    this._loadSummary();
  },
  _validCoupon() {
    if (!this.data.selectedCouponId) return null;
    return this.data.coupons.find((c) => c.id === this.data.selectedCouponId) || null;
  },
  submitOrder() {
    // BUG-6: 无同步防重入锁（setData 异步更新时连点会提交多笔重复订单）
    // BUG-7: 失败不清锁/成功提交后不校验优惠券门槛与过期状态
    this.setData({ submitting: true, errorMsg: '' });
    const coupon = this._validCoupon();
    const summary = this.data.summary;
    const ids = this.data.items.map((x) => x.id);
    return api.createOrder({
      itemIds: ids,
      couponId: coupon ? coupon.id : '',
      deliveryType: this.data.deliveryType,
      amountCents: summary.payableCents
    }).then((res) => {
      store.removePurchasedItems(ids);
      if (coupon) store.markCouponUsed(coupon.id);
      this.setData({ submitting: false, lastOrderId: res.orderId });
      return { ok: true, orderId: res.orderId };
    }).catch((err) => {
      this.setData({ submitting: false, errorMsg: (err && err.message) || '提交失败' });
      return { ok: false, error: (err && err.message) || '提交失败' };
    });
  }
});
