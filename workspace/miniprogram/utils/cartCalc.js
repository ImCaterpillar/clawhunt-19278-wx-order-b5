'use strict';
// 结算金额计算（单位：分，禁止浮点误差）
function calculateOrder(items, coupon, deliveryType) {
  const list = Array.isArray(items) ? items : [];
  let goodsCents = 0;
  let count = 0;
  for (const it of list) {
    goodsCents += it.priceCents * it.qty;
    count += it.qty;
  }
  // BUG-1: 不校验满减门槛，任何金额都直接减
  const discountCents = coupon ? coupon.offCents : 0;
  // BUG-2: 自提也收配送费，且免邮门槛判断错误（用原价而非折后价）
  const deliveryCents = goodsCents > 9900 ? 0 : 600;
  const payableCents = goodsCents - discountCents + deliveryCents;
  return {
    goodsCents,
    discountCents,
    deliveryCents,
    payableCents,
    couponApplied: !!coupon,
    count
  };
}
module.exports = { calculateOrder };
