'use strict';
// 零外部依赖微信小程序运行时模拟器：Page/App/setData 路径更新 + 可控延迟网络 mock
const fs = require('fs');
const path = require('path');

function clone(v) { return JSON.parse(JSON.stringify(v)); }

function setPath(obj, keyPath, value) {
  const tokens = keyPath.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let cur = obj;
  for (let i = 0; i < tokens.length - 1; i++) {
    const t = tokens[i];
    if (cur[t] === undefined || cur[t] === null) cur[t] = /^\d+$/.test(tokens[i + 1]) ? [] : {};
    cur = cur[t];
  }
  cur[tokens[tokens.length - 1]] = clone(value);
}

class MiniProgramSim {
  constructor(workspaceDir, netOptions) {
    this.workspaceDir = path.resolve(workspaceDir);
    this.history = [];
    this.appConfig = null;
    this.netOptions = netOptions || {};
    this.requests = [];
    this.installMocks();
    this.clearRequireCache();
  }
  clearRequireCache() {
    for (const k of Object.keys(require.cache)) {
      if (k.startsWith(this.workspaceDir + path.sep) && !k.endsWith('store.js')) delete require.cache[k];
    }
  }
  _handleRequest(opts) {
    const self = this;
    const req = { url: opts.url, method: opts.method || 'GET', data: opts.data || {} };
    self.requests.push(req);
    const delay = self.netOptions.delay ? self.netOptions.delay(req, self.requests.length - 1) : 3;
    const rule = (self.netOptions.routes || []).find((r) => (typeof r.match === 'function' ? r.match(req) : req.url.startsWith(r.match)));
    setTimeout(() => {
      if (!rule) return opts.fail && opts.fail({ errMsg: 'request:fail no mock route for ' + req.url });
      try {
        if (rule.failWith) return opts.fail && opts.fail({ errMsg: rule.failWith });
        const payload = typeof rule.reply === 'function' ? rule.reply(req) : rule.reply;
        const statusCode = (payload && payload.__status) || 200;
        const body = (payload && payload.__body !== undefined) ? payload.__body : payload;
        opts.success && opts.success({ statusCode, data: body });
      } catch (e) {
        opts.fail && opts.fail({ errMsg: String(e.message || e) });
      }
    }, delay);
  }
  installMocks() {
    const self = this;
    global.Page = (opts) => { self._lastPageOpts = opts; };
    global.App = (opts) => { self.appConfig = opts; };
    if (!global.__wxSimRouter) {
      global.__wxSimRouter = { current: this };
      global.wx = {
        request(opts) { global.__wxSimRouter.current._handleRequest(opts); },
        stopPullDownRefresh() { global.__wxSimRouter.current._stoppedPull = true; }
      };
    }
    global.__wxSimRouter.current = this;
    const appJs = path.join(this.workspaceDir, 'app.js');
    if (fs.existsSync(appJs)) require(appJs);
  }
  loadPage(relPagePath) {
    this._lastPageOpts = null;
    const full = path.join(this.workspaceDir, relPagePath);
    this.clearRequireCache();
    try { delete require.cache[require.resolve(full)]; } catch (_) {}
    require(full);
    if (!this._lastPageOpts) throw new Error('Page() not registered by ' + relPagePath);
    const opts = this._lastPageOpts;
    const inst = Object.assign({}, opts);
    inst.data = clone(opts.data || {});
    const sim = this;
    inst.setData = function (patch, cb) {
      for (const k of Object.keys(patch || {})) setPath(this.data, k, patch[k]);
      sim.history.push({ page: relPagePath, patch: clone(patch) });
      if (cb) setTimeout(cb, 0);
    };
    return inst;
  }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

module.exports = { MiniProgramSim, sleep, clone };
