'use strict';
const api = require('../../services/api');

// 后端字段：tab 'all'|'pending'|'paid'|'done'，接口参数 status 需要映射（all -> ''）
const STATUS_MAP = { all: '', pending: 'pending', paid: 'paid', done: 'done' };

Page({
  data: {
    tab: 'all',
    orders: [],
    page: 1,
    pageSize: 3,
    hasMore: true,
    loading: false,
    refreshing: false,
    errorMsg: '',
    totalCount: 0
  },
  onLoad() {
    this._reqSeq = 0;
    return this.loadList(true);
  },
  onShow() {},
  onPullDownRefresh() {
    return this.refresh();
  },
  onReachBottom() {
    return this.loadMore();
  },
  switchTab(e) {
    const next = e.currentTarget.dataset.tab;
    if (next === this.data.tab && this._hasLoadedOnce) return Promise.resolve();
    // BUG-5: 切换 Tab 未清空旧订单，残留上一个 Tab 的数据
    this.setData({ tab: next });
    return this.loadList(true);
  },
  refresh() {
    this.setData({ refreshing: true });
    return this.loadList(true).then(() => {
      this.setData({ refreshing: false });
      if (typeof wx !== 'undefined' && wx.stopPullDownRefresh) wx.stopPullDownRefresh();
    });
  },
  loadMore() {
    if (!this.data.hasMore || this.data.loading) return Promise.resolve(false);
    return this.loadList(false);
  },
  retryLoad() {
    return this.loadList(this.data.orders.length === 0);
  },
  loadList(reset) {
    // BUG-3: 并发竞态无请求序号保护，慢的旧响应会覆盖新 Tab 结果
    // BUG-4: loadMore 未递增 page，导致永远请求第一页并产生重复订单
    const page = reset ? 1 : this.data.page;
    const status = STATUS_MAP[this.data.tab];
    this.setData({ loading: true, errorMsg: '' });
    return api.fetchOrders({ status, page, pageSize: this.data.pageSize }).then((res) => {
      const merged = reset ? res.list : this.data.orders.concat(res.list);
      this.setData({
        orders: merged,
        page: page,
        hasMore: merged.length < res.total,
        totalCount: res.total,
        loading: false
      });
      this._hasLoadedOnce = true;
      return true;
    }).catch((err) => {
      this.setData({ loading: false, refreshing: false, errorMsg: (err && err.message) || '网络异常' });
      return false;
    });
  }
});
