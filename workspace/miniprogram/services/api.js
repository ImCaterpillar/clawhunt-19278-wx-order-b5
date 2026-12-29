'use strict';
// 统一走微信 wx.request 网络层，便于弱网与乱序响应测试
function request(url, method, data) {
  return new Promise((resolve, reject) => {
    wx.request({
      url,
      method: method || 'GET',
      data: data || {},
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(res.data);
        else reject(new Error('HTTP ' + res.statusCode));
      },
      fail: reject
    });
  });
}
function fetchOrders(params) {
  return request('/api/orders', 'GET', params);
}
function createOrder(payload) {
  return request('/api/orders', 'POST', payload);
}
module.exports = { fetchOrders, createOrder };
