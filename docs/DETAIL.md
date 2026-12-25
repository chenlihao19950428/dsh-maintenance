# dsh-maintenance — Model catalog refresh

让「上游上了新模型、这边选择器里没有」这件事自己解决。

> 原名 `dsh-qwen-catalog-sync`；0.8.0 起插件名为 `dsh-maintenance`，覆盖模型目录、默认模型、DSH 更新与宿主重启。

## 为什么需要它

模型的选项来自 pi-ai 的内置目录：对一个内置目录已经描述的 provider，`discoverModels` **直接回目录、不发网络请求**。所以 token plan 那边新上的模型永远不会自动出现，只能手工往 `cordis.patch.yml` 里写一条。

## 它做什么

`sync_model_catalog` 工具：

1. 用 provider 配置里的 `apiKeyEnv` 读密钥，`GET {baseURL}/models` 拉上游清单；
2. 跟当前配置的 `models` 逐个 id 比对；
3. 对每个没见过的 id 发一次 `max_tokens=1` 的对话探活 —— 图片/视频生成模型直接跳过，不会混进选择器；顺带探测 developer 角色、推理、图片输入；
4. 内置目录认识的 id 只登记 `id`（其余字段继承目录）；目录不认识的写全字段（`name`、`input`、`compat`、`reasoningEfforts`）；
5. `apply: true` 时通过 `ctx.settings.mutate` 写回 profile 配置，和设置页写配置是同一条路径，**热生效，不用重启**。

默认是 dry run；`prune: true` 才会删掉上游已下架、本地还留着的模型。

### 默认模型（0.7.0 起）

`set_default_model` 工具与面板里的「默认模型」卡，显式指定 DSH 的全局默认模型选择：
`provider` + `model` + 可选 `reasoningEffort`（思考强度）。

1. 用 `ctx.llm.listProviders()` / `listModels()` / `resolveModelInfo()` 读当前可选模型目录和每个模型支持的思考强度；
2. 保存前用 `ctx.llm.isModelInCatalog()` 与 `ctx.llm.resolveCallConfig()` 校验 provider/model/思考强度合法；
3. 写入走宿主 `agentDefaultModel.saveSelection()`，即 `@deepseek-ai/dsh-agent-default-model` 的
   `configEditor.edit`，写回 profile 配置里的 `agent-default-model` 条目，热生效；
4. 只改**新会话**的默认模型，当前会话的模型不变；写入后会读回当前值核对确实生效。

工具参数：`provider`（必填）、`model`（必填）、`reasoningEffort`（可选，省略或空串 = 使用该模型当前默认思考强度；保存时会把解析后的值固定写入 profile）、
`dryRun`（`true` 只校验并预览）。模型还没在目录里时先调 `sync_model_catalog`（`apply: true`）。

## Web 面板

不用找 agent：DSH Web 左侧栏会多一个维护入口（`main` 面板 + `sidebar.panellist` 行），按 tab 组织：「模型与默认模型」（模型目录卡 + 默认模型卡）、「DSH 更新」、「宿主重启」（后两者按宿主能力出现）。顶部标题与 tab 固定，正文区独立滚动（宿主 `main` 槽位是 `overflow: hidden` 的 flex 容器，面板根需 `height: 100%` 且正文 `overflow-y: auto`）：

- 显示每个 target 本地已登记多少个模型（可展开看 id）；
- 「检查是否有新模型」（dry run）和「刷新模型目录」（写回配置，热生效）两个按钮；
- 结果显示成几行可读的文本；写入成功后会提示「选择器若未更新，重开一次或刷新页面」。

宿主侧路由（`web-ui.js`，仅本机回环可用，走宿主 `connection` 准入闸）：

**平台差异**：Web 端（Linux/macOS npm 托管服务端）有三个 tab：模型与默认模型、DSH 更新、宿主重启（后者要求装了 `dsh-restart-planner`）。
Windows 桌面端只有「模型与默认模型」一个 tab：DSH 更新由桌面端自带更新器负责，重启直接退出程序再重新进入即可。
能力判定走 `GET /platform`：`dshUpdate` 来自 `hostEnv()`，`restartRoute` 只在非桌面端、非 Windows 且能懒加载 `dsh-restart-planner` 时为 `true`。

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/dsh-qwen-catalog/status` | 宿主 pid/uptime + 各 target 的本地模型 id |
| POST | `/dsh-qwen-catalog/sync` | `{apply, prune, provider}` → 跑一次同步，返回与工具相同的报告 |
| GET | `/dsh-qwen-catalog/default` | 当前默认选择 + 可选模型目录（含 reasoning efforts） |
| POST | `/dsh-qwen-catalog/default/set` | `{provider, model, reasoningEffort?}` → 校验并保存默认模型 |

面板用 `currentColor` + `color-mix()` 着色，自动跟随深浅色主题，没有额外主题变量依赖。

### 为什么面板会「显示成功但选择器没变」

写配置是热的：`settings/document-updated` 由 `@deepseek-ai/dsh-settings` 的 reconciler 在 raw 变化时
emit，模型选择器的客户端监听它后调 `catalog.refresh()`。但**已经渲染出来的选择器菜单**是 React 树里的旧快照；
再叠加上 pi-ai 的 `ModelCatalogDirectory.load()` 在 ready 状态会直接回缓存（只有 `refresh()`/`invalidate()` 才重取），
所以最稳的验证方式是关掉重开一次选择器，或刷新页面。0.4.0 面板在成功写入后直接提示这一点，避免误判为「没生效」。

## 参数

- `apply`：true 才写配置。
- `provider`：只刷一个 provider，省略即全部 target。
- `prune`：true = 同步移除已下架的 id（默认只增不减）。

## 配置

```yaml
config:
  targets:
    - settingsNs: llm-pi-ai
      provider: qwen-token-plan-cn
      apiKeyEnv: QWEN_TOKEN_PLAN_CN_API_KEY
      baseURL: https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1   # 可省：省略时读 pi-ai 目录里的 baseUrl
      modelDefaults:        # 内置目录不认识的模型用这套容量（目录认识的不受影响）
        contextWindow: 1000000
        maxTokens: 131072
  autoSyncMinutes: 0        # >0 = 启动后延迟 autoSyncDelaySeconds 再每 N 分钟自动登记
  autoSyncDelaySeconds: 120
```

## 边界

- 只写「探测得到的字段」，探不到的留空走默认值，不猜容量；`contextWindow` / `maxTokens` 如需固定，请在写回后手工补。
- 密钥走 `ctx.credentials.resolve(apiKeyEnv)`（管理凭据 > 环境变量），不落盘、不打印；宿主进程环境里的旧 key 失效时也能用，因为凭据里的才是权威值。
- 端点全部 `max_tokens=1`，一次同步的成本约等于几十个 token。
- **不擅自重启宿主**：模型目录同步永远热生效。只有「DSH 更新」卡换树后会自动安排一次重启，
  或用户在「宿主重启」卡里两次确认后排程；两者都经**可选**懒加载的 `dsh-restart-planner`，
  没装时整张「宿主重启」卡不出现（0.6.0 起改为能力驱动，不再是点了才报 `Cannot find module`），
  升级流水线最后一步也降级为「请手动重启」提示。需要重启时也可以用宿主的 `self_restart`。
- **按宿主裁剪**（0.6.0，0.8.0 补齐重启卡）：DSH 更新只在服务端 npm 托管的宿主可用；桌面端 / Windows / 非本机安装树
  下整组 `/update/*` 路由不注册。宿主重启卡只在非桌面端、非 Windows 且装了 `dsh-restart-planner` 时出现；
  Windows 桌面端更新走自带更新器、重启直接退出重进。换成其他机器时只需装这一个插件，不必再补装 restart-planner。
