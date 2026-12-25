# dsh-maintenance

> 原名 `dsh-qwen-catalog-sync`。现在插件已覆盖模型目录刷新、默认模型、DSH 本体更新与宿主重启，按平台自动裁剪。

让 **上游新模型自己出现在 DSH 的模型选择器里** —— 不用再手工往 `cordis.patch.yml` 里抄一条。

DSH 的模型选择器对「pi-ai 内置目录能描述的 provider」直接读本地目录、**不发网络请求**
（`@deepseek-ai/dsh-llm-pi-ai` 的 `discoverModels`），所以供应商那边上了新模型，这边永远不会自己出现。
这个插件补上了这一环：拉 provider 的 `/models`，跟本地配置逐条比对，对没见过的 id 先探活，
再走 `ctx.settings.mutate()` 写回 profile 配置 —— 和设置页写配置是同一条路径，**改完即热生效，不用重启**。

## 功能

- 🔍 **检查是否有新模型**：dry run，只报告会新增什么，不写配置
- ➕ **刷新模型目录**：写入并热生效；新模型先发一次 `max_tokens=1` 的最小请求探活
  - 探活同时判断：chat 可用 / 是否认 `developer` 角色 / 是否支持 `reasoning_effort` / 是否吃图片输入
  - 图片 / 视频 / 音频 / 路由类模型按 id 正则自动跳过，不混进文本选择器
  - 目录里已有的 id 只登记 `{ id }`（其余字段继承目录），目录没有的才写全字段
- 🖥 **Web 面板**：DSH Web 左栏「维护」→ **模型目录**卡（预览 / 刷新 / 重新读取，处处可用）与 **默认模型**卡（显式指定 provider / 模型 / 思考强度，写回 profile 并热生效）；服务端 npm 托管的宿主上另有**DSH 更新**卡（检查新版本 / 发布说明 / 兼容预检 / 一键升级），装了 `dsh-restart-planner` 时还有**宿主重启**卡（排程 / 撤销 / 自动重连）
- 🎯 **默认模型**（0.7.0 起）：在面板或工具里显式指定新会话的默认 provider / 模型 / 思考强度；只改 `agent-default-model` 那条配置，当前已开的会话不受影响
- ⬆️ **DSH 本体更新**（0.5.0 起）：查 npm 上的 `@deepseek-ai/dsh` 新版，确认后装新树 → 双校验 → 精确兼容复检 → 换树（旧树保留 `.bak-<旧版本>` 可回滚）→ 自动安排重启
- 🤖 **Agent 工具**：`sync_model_catalog`（`apply: true` 才写），默认 dry run；`set_default_model`（`provider` / `model` / `reasoningEffort`，`dryRun: true` 只预览）
- 🪶 **没有额外运行时依赖**：panel 走宿主自带的 `webServer` 路由；重启经 `dsh-restart-planner` **可选**懒加载，没装就提示手动重启

## 平台差异（Web 端 vs Windows 桌面端）

面板按宿主能力自动裁剪，不需要手动开关：

| 能力 | Web 端（Linux/macOS npm 托管服务端，如本机） | Windows 桌面端 |
| --- | --- | --- |
| 模型目录刷新（模型与默认模型 tab） | 显示，写配置热生效 | 显示，写配置热生效 |
| 默认模型 | 显示，写配置热生效 | 显示，写配置热生效 |
| DSH 更新 | 显示为「DSH 更新」tab | 不显示：Windows 桌面端自带更新功能 |
| 宿主重启 | 显示为「宿主重启」tab（装了 `dsh-restart-planner` 时） | 不显示：退出程序重新进入即可 |

判定来源是宿主 `GET /dsh-qwen-catalog/platform`：
`dshUpdate` 来自 `hostEnv()`（Electron / `DSH_PROFILE=desktop`、非 Linux/macOS 平台、非本机 npm 安装树都返回 `false`）；
`restartRoute` 仅在非桌面端、非 Windows 且能懒加载 `dsh-restart-planner` 时为 `true`。
所以本机 DSH Web 是「模型与默认模型 / DSH 更新 / 宿主重启」三个 tab，Windows 桌面端只有「模型与默认模型」一个 tab。

## 它不做什么

- **不擅自重启宿主**。只有「DSH 更新」卡完成换树后才自动安排一次重启，或由
  「宿主重启」卡经用户两次确认后排程（均经可选的 `dsh-restart-planner`，没装就
  提示手动重启）；模型目录卡写配置永远热生效、不重启。
- **不处理非 OpenAI 兼容的 `/models`**（见下面的适用范围）。
- **不猜模型容量**：目录里没有的模型只写探得到的字段；需要固定 `contextWindow`/`maxTokens` 时用 `modelDefaults`。

## 适用范围（重要）

这个插件解决的是**一类特定病因**，不是「任意厂商的模型发现」：

1. provider 挂在 `llm-pi-ai` 下、且能被 pi-ai 内置目录描述 —— 这正是「上游上新了这边永远不出现」的来源；
2. 该 provider 的 `/models` 是 OpenAI 兼容形状 `{"data":[{"id":"…"}]}`（已实测：Qwen Token Plan、DeepSeek 官方 `api.deepseek.com`）；
3. profile 里能解析到凭据（`apiKeyEnv` → `ctx.credentials.resolve`）；
4. 新 id 至少能用 `chat/completions` + `max_tokens=1` 打通（探不通的会进 `skipped`，不会被静默写入）。

**不适用**：Gemini 风格 `{"models":[{"name":"models/…"}]}`、OAuth 等非 `apiKeyEnv` 凭据、
只有非 chat 接口的厂商、以及挂在其它适配器上的 provider（例如 `llm-deepseek-api-key`
自己在启动时联网发现，不需要本插件）。要覆盖这些需要扩展 `modelListPath` / 探活方式。

## 安装

Web 界面：**Plugins → Add plugin**，填 `dsh-maintenance`（npm 发布后）或 `github:<user>/<repo>`。

命令行（以桌面版默认的 `desktop` profile 为例；Web 部署换成 `--profile web` 或你的 profile 名）：

```sh
# 还没发 npm 时直接从 GitHub 装
dsh plugin --profile desktop add github:chenlihao19950428/dsh-maintenance

# npm 发布后
dsh plugin --profile desktop add dsh-maintenance
```

装完**重启一次 DSH**：插件的宿主侧代码（工具 + `/dsh-qwen-catalog/*` 路由）要重新加载；
面板是客户端模块，之后改 UI 不用重启。

装完怎么确认真的通了：

1. 重启后左栏出现「维护」；
2. 打开面板，卡片上显示 `qwen-token-plan-cn · 本地已登记 N 个`（N > 0 说明路由和配置读取都通）；
3. 点「检查是否有新模型」应打出「远端 M 个模型 / 新增 K」，**这一步不写配置**；
4. 点「刷新模型目录」写回，再打开模型选择器看新 id。

## 配置

默认**自动发现**：profile 里凡是「配了 `apiKeyEnv` 且已有 `models` 列表」的 provider 都会同步。
想只同步某一个，或给目录里没有的新模型兜底容量：

```yaml
- insert:
    - id: qwen-catalog-sync
      name: 'dsh-maintenance'
      config:
        targets:
          - settingsNs: llm-pi-ai
            provider: qwen-token-plan-cn
            apiKeyEnv: QWEN_TOKEN_PLAN_CN_API_KEY
            baseURL: https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1  # 可省
            modelDefaults:        # 目录不认识的模型没有容量信息
              contextWindow: 1000000
              maxTokens: 131072
        autoSyncMinutes: 0        # 0 = 只手动；给分钟数 = 定时自动登记
```

字段一览：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `targets` | `[]` | 同步目标；空 = 自动发现 |
| `settingsNs` | `llm-pi-ai` | provider 所在配置命名空间 |
| `apiKeyEnv` | 取 provider 配置 | 凭据引用名，经 `ctx.credentials.resolve()` 解析 |
| `baseURL` | 读 pi-ai 目录里的 `baseUrl` | 覆盖 `/models` 的上游地址 |
| `modelDefaults` | `{}` | 新模型兜底 `contextWindow` / `maxTokens` |
| `ignoreIds` | `auto`, `decision-model-preview` | 不登记的路由类 id |
| `mediaIdPatterns` | 媒体正则 | 命中的 id 按媒体模型跳过 |
| `autoSyncMinutes` | `0` | 定时自动同步间隔 |

## 默认模型（0.7.0 起）

读当前可选模型目录（`ctx.llm.listProviders/listModels/resolveModelInfo`）里的 provider / 模型 / 思考强度，
写回 profile 配置里的 `agent-default-model` 条目（走宿主 `agentDefaultModel.saveSelection`，与设置页同一条 `configEditor` 路径，热生效）。
只改**新会话**的默认模型，当前会话的模型不变；保存前会用 `ctx.llm.resolveCallConfig` 校验 provider/model/思考强度合法。

| 路由 | 作用 |
| --- | --- |
| `GET /dsh-qwen-catalog/default` | 当前默认选择 + 可选模型目录（含 reasoning efforts） |
| `POST /dsh-qwen-catalog/default/set` | `{provider, model, reasoningEffort?}` → 校验并保存默认模型 |

Agent 工具 `set_default_model` 提供同样能力：`provider` / `model` / 可选 `reasoningEffort`，`dryRun: true` 只校验不写。
模型还没登记时先调 `sync_model_catalog`（`apply: true`）刷新目录。

## DSH 更新卡（0.5.0 起）

路由族 `/dsh-qwen-catalog/update/*`（与模型目录路由同一宿主准入）：

**只在服务端 npm 托管的宿主上挂载**（0.6.0 起）：桌面端（Electron / `DSH_PROFILE=desktop`）、
Windows 等非 Linux/macOS 平台、运行的不是本机 npm 安装树（源码检出 / 只读镜像）时，
这 4 条路由**整组不注册**、卡片不渲染 —— 这些宿主用自己的更新器升级，插件不接管。
客户端用 `GET /platform` 探测能力后再决定画哪些卡。

| 路由 | 作用 |
| --- | --- |
| `GET /platform` | 能力探测：平台 / profile / `dshUpdate`（本卡是否可用）/ `restartRoute`（宿主重启是否可用） |
| `GET /update/status?force=1` | 当前版本/安装目录、npm dist-tags、最近 8 个版本及发布时间、GitHub 发布说明（中文段）、兼容预检 |
| `POST /update/run` | 启动升级 `{version?, confirmBlockers?}`；有不兼容插件且未显式确认 → 409 附 blockers |
| `GET /update/progress` | 当前任务的步骤进度（running/succeeded/failed） |
| `POST /update/restart` | 单独安排一次宿主重启（可选 planner） |

流水线：定位安装目录 → 校验目标版本存在 → 兼容预检（估算）→ 装新树到 `<root>-next`
→ `npm install-scripts approve` + `rebuild` → `--version` / `--profile <name> --dump-config`
双校验 → **按新树卫星包实际版本精确复检** → 换树（旧树 → `<root>.bak-<旧版本>`）→ 安排重启。

安全边界：任一步失败不动当前安装树；同一时刻只允许一个升级任务；不兼容插件必须
显式确认「仍要升级（跳过不兼容插件）」；`@deepseek-ai/cordis`/`schemastery` 等独立库
按安装树实际版本判定，不跟核心版本线误报。

## Web 面板

宿主侧模型目录 2 条路由 + 能力探测 1 条 + 宿主重启 3 条 + DSH 更新 4 条（按宿主裁剪，见上一节），
全部过宿主自己的准入闸（0.2 用 `connection.requestRejection`；0.3 起交给 `webServer` 默认鉴权）：

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/dsh-qwen-catalog/platform` | 能力探测（所有宿主都有） |
| GET | `/dsh-qwen-catalog/status` | 宿主 pid/运行时长 + 每个 target 已登记的模型 id |
| POST | `/dsh-qwen-catalog/sync` | `{apply, prune, provider}` 执行同步，返回与工具相同的报告 |

面板的「检查是否有新模型」对应 `apply: false`，「刷新模型目录」对应 `apply: true`。

## 安装与排障（实测记录）

以下是 0.3.x 在真实 desktop profile 上装、用时踩到的问题，0.4.0 已按此修正。

### 1. 面板红字 `Cannot find module 'dsh-restart-planner/core'`

0.3.x 的「宿主重启」卡在宿主侧懒加载 `dsh-restart-planner/core`，但 `package.json` 没声明这个依赖，
profile 里没装就整张卡报错，连带看起来像「插件坏了」。
**修复**：0.4.0 直接移除重启功能与这个依赖，重启交给宿主自带的 `self_restart`。
如果还在用旧版且暂时不想升级，可临时补装：`dsh plugin --profile <name> add dsh-restart-planner@0.4.6`（这只是绕过，不推荐长期保留）。

### 2. 点「刷新模型目录」显示成功，选择器里还是没有

先确认写没写进去：面板 `/status` 的「本地已登记 N 个」应增加；或直接看 profile 的 `cordis.patch.yml` 的 `models:`。
配置侧是热生效的（设置页改配置同一条路径），但**已打开的模型选择器有客户端缓存**：关掉重开一次选择器菜单，
或者刷新页面，新 id 就会出现（0.4.0 面板在写入成功后会直接打出这句提示）。
另外核对 target 的 `provider` 是不是你正在用的那个 —— 写到别的 provider 下，当前选择器当然看不到。

### 3. 面板显示 `HTTP 401` / 「需要先登录 DSH」

`/dsh-qwen-catalog/*` 与宿主自身 API 共用准入闸。面板请求带的是 `credentials: 'same-origin'`，
所以要**从 DSH Web 页面里打开面板**；用 `curl` 直接在命令行打这个路由会 401（没有页面的 token/cookie），这是预期行为，不是插件没装好。

### 4. 同步时报上游 `401` / 拿错 key

密钥走 `ctx.credentials.resolve(apiKeyEnv)`，优先级是**管理凭据 > 进程环境变量**。
宿主 `~/.dsh/.credentials.yaml` 的 `refs` 段里登记的那把才是权威值；环境变量里可能还躺着已经轮换掉的旧 key（实测过：旧 key 打 `/models` 直接 401）。
面板和工具都只报上游错误，不会打印密钥。

### 5. 明明写进了 profile，重启后又没了

确认装插件的 profile 和启动 DSH 的 profile 是同一个（`dsh plugin --profile <name>`）。
`apply` 写的是该 profile 的 patch 文档；写到 `default` 里、却用 `desktop` 启动，就会看到「热生效后重启丢失」。

## 要求

- DSH `0.2.2-rc.5` 及以上（0.2.1 没有 `dsh.client` 契约与 `ctx.settings.mutate` 的 volatile 热写）
- Node `>= 22`

## License

MIT
