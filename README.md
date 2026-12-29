# FreshExpress 微信小程序订单中心评测题包（ClawHunt #19278）

## 一、交付内容映射（对应验收标准 5 条）
| 验收标准 | 交付文件与证据 |
|---|---|
| 1. 完整功能开发题：任务说明、初始 workspace、参考解、verifier | `TASK.md`；初始病灶代码 `workspace/`；`solution/reference.patch` + `solution/alternative.patch`；`verifier/` |
| 2. 环境独立启动稳定复现 | 零 npm 依赖（仅需 Node.js ≥ 18），`Dockerfile`（`node:20-alpine`），`--network none` 可离线运行 |
| 3. 独立复核覆盖功能/回归/正确性/交互 | `verifier/wx_simulator.js`（自研 Page/App/setData 路径更新与可控延迟 wx.request 模拟器）+ `verifier/cases.js`（13 组用例 T01~T13） |
| 4. 不完整实现与规避不通过；不同正确实现均通过 | `solution/reference.patch` 与 `solution/alternative.patch` 均 13/13 通过（rc=0）；初始 workspace 仅 3/13（rc=1）；`verifier/mutants.js` 16 个变异体 16/16 全部拒绝 |
| 5. 来源与授权说明 | 全部代码由交付团队原创构建，无第三方素材、无真实用户数据或凭证；MIT License（明确允许 AI 模型训练、评测与改写加工） |

## 二、目录结构
```
TASK.md                        # 题目业务规格与约束
workspace/                     # 初始带真实病灶的小程序工程（含 app.json / project.config.json）
  miniprogram/
    app.js
    utils/cartCalc.js          # 病灶：满减无门槛、自提收运费、未按折后免邮
    utils/store.js             # 跨页面共享内存状态（购物车、优惠券、核销）
    services/api.js            # wx.request Promise 封装
    pages/orderList/           # 病灶：无请求序号防竞态、page 不递增、切 Tab 不清空
    pages/checkout/            # 病灶：无同步防重入、空购物车提交、核销与回滚边界
solution/
  reference.patch              # 参考解（标准 git unified diff，a/workspace/... b/workspace/...）
  alternative.patch            # 第二套独立正确实现
verifier/
  wx_simulator.js              # 纯 Node 零依赖小程序运行时沙箱
  cases.js                     # 13 组独立功能/回归/竞态/交互测试
  run_all.js                   # 测试入口，支持 WORKSPACE_DIR，全过退出 0
  mutants.js                   # 16 个残缺/作弊变异体拒绝测试（>=12 要求）
Dockerfile                     # node:20-alpine 一键离线验证
evidence/                      # clean_verify.log + 真实结果 PNG 截图
LICENSE                        # MIT + 训练与评测授权声明
```

## 三、一键复现命令（本机或 Docker）
```bash
# 1. 初始未修复工程 -> 预期 3/13 通过，退出码 1
node verifier/run_all.js

# 2. 干净副本应用参考解 -> 预期 13/13 通过，退出码 0
rm -rf /tmp/ref && cp -r . /tmp/ref
git -C /tmp/ref apply solution/reference.patch
WORKSPACE_DIR=/tmp/ref/workspace node verifier/run_all.js

# 3. 干净副本应用第二实现 alternative.patch -> 同样 13/13 通过，退出码 0
rm -rf /tmp/alt && cp -r . /tmp/alt
git -C /tmp/alt apply solution/alternative.patch
WORKSPACE_DIR=/tmp/alt/workspace node verifier/run_all.js

# 4. 变异测试 -> 16/16 REJECTED，退出码 0
node verifier/mutants.js

# 5. Docker 离线复现（容器内默认对 /app/workspace 执行 verifier/run_all.js；若挂载已打补丁 workspace 可传 -e WORKSPACE_DIR=...）
docker build -t wx-b5-verify .
docker run --rm --network none wx-b5-verify
```

## 四、verifier 设计说明（防规避与兼容性）
- **交互与竞态真实模拟**：`wx_simulator.js` 通过拦截 `Page(opts)` 构造页面实例，实现 `this.setData(patch)` 的点路径与数组下标解析（如 `'orders[0].status'`）及视图更新历史记录；`wx.request` 支持按请求序号/参数注入可控网络延迟，稳定复现「先发慢响应晚到覆盖新 Tab」与「连点并发提交」场景。
- **不锁定具体实现**：测试仅断言公开数据契约（`data` 字段、`summary` 计算值、网络请求次数与参数、store 状态与返回结果对象），不检查内部私有函数名，故不同正确实现（如 `reference` 的扁平计算与 `alternative` 的策略拆分函数）均可满分通过。
- **防硬编码**：请求参数校验（status 映射、page 递增）、去重合并、失败重试与跨实例缓存单例校验共同防止针对单一快照硬编码返回值。

## 五、来源、知识产权与训练授权声明
- 本评测包全部业务代码、模拟器、测试用例、文档均为本次任务原创编写，未引用任何第三方开源仓库代码，不含生产数据、个人隐私或有效凭证；默认 `appid` 为微信官方测试占位 `touristappid`。
- 授权：以 MIT 许可证发布（见 `LICENSE`），明确授权买方及平台将本包全部内容用于 AI 模型训练、微调、评测（benchmark）、派生改写与商业工程评测用途。
