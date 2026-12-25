# dsh-maintenance

DSH 维护插件：通过 Web 面板或 Agent 工具完成模型目录刷新、默认模型设置、DSH 本体升级和宿主重启。面板按宿主能力自动裁剪，Web 端与 Windows 桌面端各自显示可用功能。

## 模型目录刷新

DSH 的模型选择器对 pi-ai 内置目录已经描述的 provider 不会主动联网发现新模型。本插件补上这一环：

- **检查是否有新模型**：dry run，只报告新增内容，不写配置。
- **刷新模型目录**：拉取 provider 的 `/models`，与本地配置逐个 id 比对；对未见过的模型先探活（chat、`developer` 角色和图片输入使用 `max_tokens=1`，推理最多 `max_tokens=64`），再把可用模型写入 profile 配置并热生效。
- **自动探测字段**：聊天可用性、`developer` 角色、`reasoning_effort` 和图片输入支持；图片、视频、音频等非对话模型按 id 自动跳过。
- **保留本地结构**：内置目录已认识的模型只登记 `id`，其余字段继承目录；目录不认识的模型写入完整字段。
- **凭据安全**：通过 `ctx.credentials.resolve(apiKeyEnv)` 读取密钥，不落盘、不打印。

默认只做检查；`apply: true` 才写配置。`prune: true` 才会移除上游已下架的本地模型。

## 默认模型设置

在面板或 Agent 工具里显式指定新会话的默认 provider、模型和思考强度：

- 读取当前可选模型目录，列出 provider、模型和可用的思考强度。
- 保存前校验 provider、模型和思考强度是否合法。
- 通过宿主 `agentDefaultModel.saveSelection()` 写入 profile 配置，和设置页走同一条热更新路径。
- 只影响**新会话**的默认模型，当前已开的会话不变；保存后会读回确认。

对应工具：`set_default_model`，参数为 `provider`、`model`、可选 `reasoningEffort`，`dryRun: true` 只校验不写入。

## DSH 本体更新

在 Linux/macOS 上由 npm 托管的 Web 服务端，面板提供「DSH 更新」tab：

- 查询 npm 上 `@deepseek-ai/dsh` 的新版本、发布时间和 GitHub 发布说明。
- 升级前做插件兼容预检：检查 profile 插件的 `peerDependencies`、`engines.dsh` 与目标版本是否兼容；有不兼容插件时需确认后才继续。
- 升级流水线：安装新树到 `<root>-next` → `install-scripts approve` / `rebuild` → `--version` 和 `--profile <name> --dump-config` 双校验 → 按新树实际版本精确复检 → 替换安装树，旧树保留为 `<root>.bak-<旧版本>` 以便回滚 → 安排宿主重启。
- 任一步失败都不会改动当前安装树；同一时刻只允许一个升级任务。

Windows 桌面端使用应用自带的更新器，本插件不挂载更新路由、不显示更新 tab。

## 宿主重启

Web 服务端面板提供「宿主重启」tab，也可以通过 Agent 工具 `self_restart` 操作：

- 排程重启、取消排程、查看状态和重启报告。
- 先等本轮会话回复完成后，再按会话日志静默时间执行重启。
- 重启后自动向原会话投递「继续」，并保留历史重启报告。

Windows 桌面端不显示重启 tab，直接退出程序再重新进入即可。

## 平台差异

面板能力由宿主自动判定，不需要手工开关：

| 能力 | Web 端（Linux/macOS npm 托管服务端） | Windows 桌面端 |
| --- | --- | --- |
| 模型目录刷新 | 显示，写配置热生效 | 显示，写配置热生效 |
| 默认模型 | 显示，写配置热生效 | 显示，写配置热生效 |
| DSH 更新 | 「DSH 更新」tab | 不显示，使用桌面端自带更新器 |
| 宿主重启 | 「宿主重启」tab | 不显示，退出后重新进入 |

判定入口为 `GET /dsh-qwen-catalog/platform`：`dshUpdate` 来自宿主环境检查（Electron / `DSH_PROFILE=desktop`、非 Linux/macOS、非本机 npm 安装树返回 `false`）；`restartRoute` 仅在非桌面端、非 Windows 时返回 `true`。

## Agent 工具

- `sync_model_catalog`：检查或刷新模型目录，默认 dry run，`apply: true` 才写配置。
- `set_default_model`：设置新会话默认 provider / 模型 / 思考强度；默认写入，`dryRun: true` 时只校验不写入。
- `self_restart`：排程、查看、取消宿主重启，或在重启后继续原会话。

## 安装

Web 界面：**Plugins → Add plugin**，填写 `dsh-maintenance`（npm 发布后）或 `github:<user>/<repo>`。

命令行示例（使用实际启动 DSH 的 profile，例如 `web` 或 `desktop`）：

```sh
dsh plugin --profile web add github:chenlihao19950428/dsh-maintenance

# npm 发布后
dsh plugin --profile web add dsh-maintenance
```

安装或升级插件后重启一次 DSH，让宿主侧工具和路由重新加载。

## 配置

默认自动发现：profile 中凡是配置了 `apiKeyEnv` 且已有 `models` 列表的 provider 都会被同步。也可以只同步指定 provider，并为目录中没有的模型提供容量兜底：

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
            modelDefaults:
              contextWindow: 1000000
              maxTokens: 131072
        autoSyncMinutes: 0
```

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `targets` | `[]` | 同步目标；空 = 自动发现 |
| `settingsNs` | `llm-pi-ai` | provider 所在配置命名空间 |
| `apiKeyEnv` | 取 provider 配置 | 凭据引用名，经 `ctx.credentials.resolve()` 解析 |
| `baseURL` | 读 provider 配置；未配置时读 pi-ai 目录里的 `baseUrl` | target 配置的上游地址兜底，仅在 provider 未配置时生效 |
| `modelDefaults` | `{}` | 新模型兜底 `contextWindow` / `maxTokens` |
| `ignoreIds` | `auto`, `decision-model-preview` | 不登记的路由类 id |
| `mediaIdPatterns` | 媒体正则 | 命中的 id 按媒体模型跳过 |
| `autoSyncMinutes` | `0` | 定时自动同步间隔（分钟） |
| `autoSyncDelaySeconds` | `120` | 定时同步首次延迟 |

## Web 路由

路由前缀为 `/dsh-qwen-catalog`，由宿主 Web 服务鉴权，从 DSH Web 页面打开时自动带上同源凭据：

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/platform` | 探测平台、更新和重启能力 |
| GET | `/status` | 宿主信息与各 provider 已登记的模型 |
| POST | `/sync` | 执行模型目录检查或刷新 |
| GET | `/default` | 当前默认模型与可选模型目录 |
| POST | `/default/set` | 校验并保存默认模型 |
| GET | `/update/status` | 查询新版本、发布说明和兼容预检 |
| POST | `/update/run` | 启动 DSH 升级 |
| GET | `/update/progress` | 查询升级进度 |
| POST | `/update/restart` | 安排升级后的宿主重启 |
| GET | `/restart` | 读取重启状态和报告 |
| POST | `/restart/schedule` | 排程重启 |
| POST | `/restart/cancel` | 取消排程 |

## 适用边界

- 模型发现面向配置在 `llm-pi-ai` 下、提供 OpenAI 兼容 `/models` 且能解析到 API Key 的 provider；已实测支持 Qwen Token Plan 和 DeepSeek 官方接口。
- 不处理 Gemini 风格 `/models`、OAuth 凭据、非 chat 接口或挂在其他适配器上的 provider。
- 模型容量不猜测：探不到的字段不写入，需要固定 `contextWindow` / `maxTokens` 时使用 `modelDefaults`。
- 模型目录写入和默认模型设置热生效，不会重启宿主；只有升级 DSH 或用户明确排程时才重启。
- 升级 DSH 仅在 Linux/macOS npm 托管 Web 服务端可用；Windows 桌面端使用自带更新器。

## 使用提示

- 模型目录刷新成功后若模型选择器没有立刻变化，关闭并重新打开选择器，或刷新页面。
- 面板请求需要同源会话；从 DSH Web 页面打开即可，不需要手工复制令牌。
- 配置写入当前运行 profile；安装或升级插件时请确保 `--profile` 与启动 DSH 使用的 profile 一致。
- 密钥以宿主管理凭据为准；若上游返回 401，检查凭据引用是否正确。

## 要求

- DSH `0.2.2-rc.5` 及以上
- Node `>= 22`

## License

MIT
