# 微信小程序功能开发：FreshExpress 订单列表与结算中心修复与增强（困难）

## 背景
FreshExpress 是一款社区团购微信小程序（项目根 `app.json`、`project.config.json`，业务代码位于 `workspace/miniprogram/`）。当前「我的订单」与「确认订单」两个核心页面在联调中暴露出多处缺陷：快速切换订单状态 Tab 时出现串单覆盖、分页加载重复请求第一页、结算页连点产生重复订单、优惠券满减与自提配送费规则计算错误等。你需要在不破坏已有功能的前提下完成修复与增强。

## 允许修改范围
仅允许修改 `workspace/miniprogram/` 下的 `.js` 业务文件（推荐集中在 `utils/cartCalc.js`、`pages/orderList/orderList.js`、`pages/checkout/checkout.js`，也可新增模块）。不得修改或依赖外部第三方 npm 包；运行时仅存在标准微信小程序全局对象（`Page`、`App`、`wx.request`、`wx.stopPullDownRefresh`），无 `window`/`DOM`。

## 功能验收要求
### 1. 结算金额与优惠券规则（`utils/cartCalc.js`）
- 所有金额均以整数「分」计算；`goodsCents = Σ priceCents * qty`。
- 优惠券仅在 **未使用（`!coupon.used`）且商品金额 `goodsCents >= coupon.thresholdCents`** 时生效，抵扣 `offCents`；否则 `discountCents = 0`。
- 返回对象包含：`{ goodsCents, discountCents, deliveryCents, payableCents, couponApplied, count }`。其中 `couponApplied` 表示本次是否实际抵扣（抵扣额 > 0）。
- 配送费规则：自提（`deliveryType === 'pickup'`）配送费为 `0`；快递配送在 **折后金额（goodsCents - discountCents）>= 9900** 时免邮（`0`），否则收 `600` 分。`payableCents = goodsCents - discountCents + deliveryCents`。
- `store.getAvailableCoupons()` 仅返回未核销优惠券。

### 2. 订单列表页（`pages/orderList/orderList.js`）
- 状态映射：`all -> ''`、`pending -> 'pending'`、`paid -> 'paid'`、`done -> 'done'`。通过 `api.fetchOrders({ status, page, pageSize })` 请求。
- `onLoad` 加载第 1 页；`switchTab({ currentTarget: { dataset: { tab } } })` 切换 Tab 时立即清空 `orders`、重置 `page=1` 与 `hasMore=true`，并发起新查询（重复点击当前 Tab 且已加载过则不重复请求）。若重复点击同一 Tab 但尚未完成首次加载，允许直接重新加载或返回进行中 Promise。
- **并发竞态安全**：快速切换 Tab 或下拉刷新时，先发起的慢请求晚返回不得覆盖后发请求的结果（包括列表、`loading`、`errorMsg` 等状态）。推荐使用单调递增 `_reqSeq` 或 Abort 标记。
- **分页**：`loadMore()` 请求 `this.data.page + 1` 页，成功后累加合并并按订单 `id` 去重、更新 `page`、`hasMore = merged.length < res.total`；当 `hasMore=false` 或正在加载（`loading=true`）时忽略 `loadMore()`。
- **下拉刷新**：`refresh()` 将 `refreshing` 置 `true` 并重新加载第一页，结束后恢复 `refreshing=false` 并调用 `wx.stopPullDownRefresh()`。
- **异常处理**：请求失败时 `loading=false`、清空或保留合理旧数据、设置非空 `errorMsg`；`retryLoad()` 可恢复加载并清空 `errorMsg`。

### 3. 结算页（`pages/checkout/checkout.js`）
- `onLoad` / `_loadSummary` 从 `utils/store.js` 读取已勾选商品与可用优惠券并计算 `summary`；`selectCoupon({ currentTarget: { dataset: { id } } })` 与 `switchDelivery({ currentTarget: { dataset: { type } } })` 实时更新 `summary`。跨页面共享同一个 `store` 单例状态。
- **防重入**：`submitOrder()` 在网络请求未结束前，后续并发调用必须立即返回 `Promise<{ ok: false, error: string }>`（或拒绝且不发起新 POST），**整个在途期间只允许发出 1 次 POST `/api/orders`**。建议用同步实例字段 `this._submitting` 加锁（不能仅依赖异步渲染的 `data.submitting`）。
- **空结算项拦截**：若当前无勾选商品（`items.length === 0`），不得发出 POST，返回 `{ ok: false, ... }` 并设置非空 `errorMsg`。
- **成功分支**：请求成功返回 `{ ok: true, orderId }`、更新 `lastOrderId`、`submitting=false`；从 `store` 移除已购商品（未勾选商品保留），若本次使用了优惠券则调用 `store.markCouponUsed(id)` 核销，确保其他页面读取不到已用券。
- **失败分支**：HTTP 非 2xx 或网络失败时返回 `{ ok: false, error }`，恢复 `submitting=false` 与内部锁，设置 `errorMsg`，**不核销优惠券、不移除购物车商品**，用户可再次调用 `submitOrder()` 重试成功。

## 本地自测方式
```bash
# 初始代码运行（预期退出码 1）
node verifier/run_all.js
# 对任意副本指定被测目录
WORKSPACE_DIR=/path/to/workspace node verifier/run_all.js
```
完整说明见 `README.md`。`solution/reference.patch` 与 `solution/alternative.patch` 为两套不同正确实现。
