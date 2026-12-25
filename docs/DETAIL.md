# dsh-maintenance

DSH 维护面板：模型目录刷新、默认模型设置、DSH 本体升级与宿主重启。按宿主能力自动显示可用功能。

## 模型目录刷新

`sync_model_catalog` 工具和面板的「模型目录」卡负责发现 provider 的新模型：

1. 从 provider 配置读取 `apiKeyEnv`，经 `ctx.credentials.resolve()` 获取密钥，然后请求 `GET {baseURL}/models`。
2. 将上游清单与 profile 中已配置的 `models` 按 id 比对。
3. 对未见过的 id 发一次 `max_tokens=1` 的 chat 探活；同时探测 `developer` 角色、`reasoning_effort` 和图片输入支持。图片、视频、音频等媒体模型按 id 正则跳过。
4. 内置目录认识的 id 只写 `id`，其余字段继承目录；不认识的 id 写入完整字段。
5. `apply: true` 时通过 `ctx.settings.mutate()` 写回 profile 配置，与设置页共用热更新路径；`apply: false` 只做预览。

`prune: true` 会移除上游已下架且本地仍存在的模型；默认只增不减。模型目录写入不会重启宿主。

## 默认模型设置

`set_default_model` 工具和「默认模型」卡用于指定新会话的默认选择：

- 用 `ctx.llm.listProviders()`、`listModels()`、`resolveModelInfo()` 读取可选 provider、模型与思考强度。
- 保存前用 `ctx.llm.isModelInCatalog()` 和 `resolveCallConfig()` 校验选择合法。
- 通过宿主 `agentDefaultModel.saveSelection()` 写入 profile 的 `agent-default-model` 配置，热生效。
- 只影响新会话默认值；保存后读取当前配置核对结果。

参数包括 `provider`、`model`、可选 `reasoningEffort`，以及 `dryRun`。模型尚未登记时先刷新模型目录。

## DSH 本体更新

「DSH 更新」tab 面向 Linux/macOS 上由 npm 托管的 Web 服务端：

1. 查询 npm 上 `@deepseek-ai/dsh` 的新版本、发布时间及 GitHub 发布说明。
2. 做插件兼容预检，检查 profile 依赖的 `peerDependencies` 与 `engines.dsh`；不兼容项需要显式确认。
3. 升级时先安装新树到 `<root>-next`，执行 `install-scripts approve` 和 `rebuild`。
4. 用 `--version` 与 `--profile <name> --dump-config` 双校验，再按新树的实际卫星包版本复检兼容性。
5. 将新树替换为运行树，旧树保留为 `<root>.bak-<旧版本>` 用于回滚，然后安排宿主重启。

任一步失败都不会改动当前安装树；同一时间只允许一个升级任务。桌面端、Windows、非本机 npm 安装树不注册更新路由，也不显示更新 tab。

## 宿主重启

Web 服务端提供「宿主重启」tab，内置 Agent 工具 `self_restart`：

- `schedule`：排程重启，等待当前回复完成和会话日志静默后执行。
- `status`：查看宿主进程、运行时间和待执行排程、上次报告。
- `cancel`：取消尚未执行的排程。
- `resume`：手动投递重启后的继续消息。

重启后插件会把「继续」写回原会话，并保存本次排程、历史报告和恢复标记。

## Web 面板

面板入口位于 DSH Web 左侧栏维护入口，内容按宿主能力划分为 tab：

1. **模型与默认模型**：模型目录卡与默认模型卡。
2. **DSH 更新**：仅 Linux/macOS npm 托管的 Web 服务端。
3. **宿主重启**：仅 Web 服务端。

面板顶部标题和 tab 固定，正文区域独立滚动。界面以 `currentColor` 与 `color-mix()` 着色，跟随宿主深浅色主题。

能力判定使用 `GET /dsh-qwen-catalog/platform`：`dshUpdate` 来自宿主安装环境检查，`restartRoute` 仅在非桌面端、非 Windows 时返回 `true`。

### 路由

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/dsh-qwen-catalog/platform` | 平台与能力探测 |
| GET | `/dsh-qwen-catalog/status` | 宿主信息与已登记模型 |
| POST | `/dsh-qwen-catalog/sync` | 检查或刷新模型目录 |
| GET | `/dsh-qwen-catalog/default` | 当前默认模型和可选模型目录 |
| POST | `/dsh-qwen-catalog/default/set` | 校验并保存默认模型 |
| GET | `/dsh-qwen-catalog/update/status` | 查询新版本、发布说明和兼容性 |
| POST | `/dsh-qwen-catalog/update/run` | 启动 DSH 升级 |
| GET | `/dsh-qwen-catalog/update/progress` | 读取升级进度 |
| POST | `/dsh-qwen-catalog/update/restart` | 安排升级后的重启 |
| GET | `/dsh-qwen-catalog/restart` | 重启状态和报告 |
| POST | `/dsh-qwen-catalog/restart/schedule` | 排程重启 |
| POST | `/dsh-qwen-catalog/restart/cancel` | 取消排程 |

路由由宿主 Web 服务统一鉴权，从 DSH Web 页面中访问时使用同源会话。

## 配置

```yaml
config:
  targets:
    - settingsNs: llm-pi-ai
      provider: qwen-token-plan-cn
      apiKeyEnv: QWEN_TOKEN_PLAN_CN_API_KEY
      baseURL: https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1
      modelDefaults:
        contextWindow: 1000000
        maxTokens: 131072
  autoSyncMinutes: 0
  autoSyncDelaySeconds: 120
```

`targets` 为空时自动发现可用 provider；`autoSyncMinutes` 为 0 表示只手动同步。

## 边界

- 只服务 OpenAI 兼容 `/models` 且能解析 API Key 的 `llm-pi-ai` provider。
- 密钥只从宿主凭据解析，不写入磁盘、不打印。
- chat 探活使用 `max_tokens=1`，推理能力探活最多使用 `max_tokens=64`；媒体模型直接跳过。
- 不猜测模型容量，固定容量通过 `modelDefaults` 配置。
- 模型刷新和默认模型设置热生效；重启由用户触发或 DSH 升级流水线触发。
- 面板写入当前 profile；安装插件和启动 DSH 需要使用同一个 profile。
