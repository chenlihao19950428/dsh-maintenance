# Changelog

## 0.9.0

**内置宿主重启能力，不再需要另装 dsh-restart-planner。**

- 包内新增 `lib/restart`（基于 dsh-restart-planner 0.4.7，MIT）：提供 `self_restart` 工具（schedule / status / cancel / resume）、重启后自动继续、重启报告；`lib/restart/index.js` 随主插件 `dsh-maintenance` 一起加载。
- Web 服务端“宿主重启”tab 改为按平台直接出现（非桌面端、非 Windows），`restartRoute` 不再懒加载外部插件。
- DSH 升级流水线最后一步自动排程重启，同样走包内实现。
- 保留旧状态目录 `<DSH_HOME>/dsh-restart-planner`，兼容历史报告与待恢复会话标记。
- 升级时请先卸载旧的 `dsh-restart-planner`；若仍同时安装，内置模块检测到已有 `self_restart` 会自动跳过，避免重复注册与重复投递。
- 平台能力描述同步更新：Web 端三 tab，Windows 桌面端仅模型 tab（自带更新器、退出重进即重启）。

## 0.8.0

**插件改名 `dsh-maintenance`，并把 Web 端 / Windows 桌面端的能力差异写进描述。**

- 包名与插件标识改为 `dsh-maintenance`（原 `dsh-qwen-catalog-sync`）；路由前缀 `/dsh-qwen-catalog/*` 与配置条目 id `qwen-catalog-sync` 保持不变以兼容已有配置。
- 平台裁剪补齐：宿主重启（`restartRoute`）只在非桌面端、非 Windows 且能懒加载 `dsh-restart-planner` 时为 `true`；Windows 桌面端只保留「模型与默认模型」一个 tab。
- README / docs / locale 描述写清 Web 端三个 tab（模型与默认模型、DSH 更新、宿主重启）与 Windows 桌面端一个 tab 的差异：Windows 自带更新器负责 DSH 更新，退出程序重新进入即可重启；面板副标题也会按探测结果显示这段说明。

## 0.7.1

**维护面板改版：固定顶部 tab + 内容区独立滚动。**

- 面板从「四张卡一长列」改为「模型与默认模型 / DSH 更新 / 宿主重启」三个 tab（更新、重启按宿主能力出现），默认打开「模型与默认模型」。内容区 `max-width: 960px`，卡片与间距放宽。
- 修复面板无法滚动：宿主 `main` 槽位是 `overflow: hidden` 的 flex 容器，面板根改为 `height: 100%; min-height: 0; display: flex; flex-direction: column`，标题与 tab 固定，正文 `.mcs-body` 自己 `overflow-y: auto`。

## 0.7.0

**新增「默认模型」维护：显式指定全局默认 provider / 模型 / 思考强度。**

- Web 维护面板新增「默认模型」卡（`agent-default-model`）：列出当前可选 provider / 模型及每个模型支持的思考强度，保存后写回 profile 配置并热生效；只影响新会话默认值，当前会话模型不变。
- 新增 Agent 工具 `set_default_model`：`provider` / `model` / 可选 `reasoningEffort`，`dryRun: true` 只校验不写；模型不在目录时先 `sync_model_catalog`（`apply: true`）。
- 新增宿主路由 `GET /dsh-qwen-catalog/default`、`POST /dsh-qwen-catalog/default/set`；保存走宿主 `agentDefaultModel.saveSelection`，保存前用 `ctx.llm.isModelInCatalog` / `resolveCallConfig` 校验，保存后读回核对。
- 模型目录刷新成功后，默认模型卡自动重新读取目录（新加的模型立即出现在下拉里）。

## 0.6.1

**修复 0.6.0 在 DSH bash 工具里会把 DSH 更新卡误判为不可用。**

- `DSH_INSTALL_DIR` 是 DSH 自己给 bash 工具注入的变量（`shell-env`：`= dirname(profile.installAnchor)`），指的是**运行中 `@deepseek-ai/dsh` 的 package.json 目录**（如 `/opt/dsh/node_modules/@deepseek-ai/dsh`），不是安装根。0.6.0 拿它和 argv 树做「互相包含」比对，于是从 bash 里发出的请求会把不可用判定写进缓存，面板上的 DSH 更新卡直接消失（宿主已重启，路由其实在）。
- 改为只按「锚点是否落在 argv 树内」判定，并接受锚点为包目录 / `node_modules` / 安装根三种形态；不再读 `DSH_INSTALL_ROOT`、`DSH_ROOT`（语义不保证一致，误判同样会让整卡消失）。

## 0.6.0

**按宿主类型裁剪维护面板：DSH 更新与宿主重启只在能用的宿主上出现，换机器不用再装一堆插件。**

- 「DSH 更新」卡增加宿主判定 `hostEnv()`：桌面端（Electron / `DSH_PROFILE=desktop`）、Windows 等非 Linux/macOS 平台、以及运行的不是本机 npm 安装树（源码检出 / 只读镜像）时，**整组 `/update/*` 路由不注册、卡片不渲染**。这些宿主用自带的更新方式升级，插件不去动它们的安装树。
- `installInfo()` 去掉写死的 `/opt/dsh` 兜底，新增 `DSH_INSTALL_DIR`（运行时包的 package.json 目录）提示与 `lib/bin.js` 存在性校验；argv 树与宿主自报安装目录不一致时判定为「非本机 npm 托管」。
- Windows 兼容：`npm.cmd` 走 shell 启动、`windowsHide`，避免 spawn 找不到 npm。
- 新增 `GET /dsh-qwen-catalog/platform` 能力探测；维护面板只请求一次，按结果决定画哪几张卡。**「宿主重启」卡也改为能力驱动**：懒加载 `dsh-restart-planner` 失败时整卡不出现（不再点了才报错），因此装这一插件即可，不必再额外装 restart-planner；有该插件时升级流水线最后一步自动安排重启，没有就降级为手动重启提示。
- 模型目录卡在所有宿主上照常可用。

## 0.5.2

**修复 DSH 0.3 升级后维护页两张卡都报「需要先登录 DSH / not admitted」，并恢复「宿主重启」卡。**

- 准入：DSH 0.3 移除了 `connection.requestRejection`，改由 `webServer` 路由的 `auth` 策略（默认 `required`，走 token cookie）在 handler 之前鉴权；旧回退把经 `startroot.cn/dsh/` 反代的请求（Host 非 loopback）一律 403。现在检测到 0.3+ 的 `connection` 服务（无 `requestRejection`）就交给 webServer 自己判；仅极老宿主才退回 loopback 检查。
- 面板恢复独立的「宿主重启」卡（v0.3.1 曾被 0.4.0 移除）：`GET /restart`、`POST /restart/schedule`、`POST /restart/cancel`，经可选懒加载的 `dsh-restart-planner/core` 排程/撤销，页面自动重连。
- 修复 0.5.0 起 DSH 更新卡与模型目录卡在 0.3 上全部 403 的问题。

## 0.5.1

**修复「更新内容（发布说明）」残留 HTML 片段的问题。**

- 中文段切片从 `<h2 id="cn-…">` 的开标签起算，不再把 `id="cn-…">` 的来源残留带进正文；同时剥掉 HTML 注释、`&nbsp;` 与 Markdown 标题符号（`###`）。

## 0.5.0

**新增「DSH 更新」卡：检查并一键升级 DSH 本体。** 面板入口改回「维护」（模型目录卡保留）。

- 检查 `@deepseek-ai/dsh` 的 npm dist-tags/latest 与发布时间，拉 GitHub 发布说明（中文段，拉不到自动降级）。
- 升级前做**插件兼容预检**：profile 每个依赖的 `peerDependencies`（`@deepseek-ai/*`）与 `engines.dsh` 对目标版本做 semver 判定；有不兼容插件时红字列出，必须显式确认「仍要升级（跳过不兼容插件）」才继续。
- 升级流水线：装新树到 `<安装目录>-next` → `npm install-scripts approve` + `rebuild` → `--version` / `--profile <name> --dump-config` 双校验 → **按新树卫星包实际版本精确复检** → 换树（旧树保留为 `<安装目录>.bak-<旧版本>` 可回滚）→ 经 restart-planner 安排重启。
- restart-planner 是**可选**依赖（懒加载，没装就提示手动重启/找 agent `self_restart`），不再出现 0.3.x 的整卡红字。
- 任一步失败不动当前安装树；同一时刻只允许一个升级任务；面板实时显示步骤进度。
- 路由族 `/dsh-qwen-catalog/update/status|run|progress|restart`，与模型目录路由同一宿主准入（`connection.requestRejection`）。
- 公共件抽到 `shared.js`（准入/JSON/profile 目录/planner 懒加载），`web-ui.js` 与 `self-update.js` 共用。

## 0.4.1

**修复新模型显示名丢点、厂商缩写不大写的问题。**

- `titleOf` 之前把 `.` 也当分隔符、用空格连接，导致 `glm-5.4` 显示成「Glm 5 4」、
  `kimi-k3.1-pro` 显示成「Kimi K3 1 Pro」。现在保留版本号里的点、用连字符连接，
  并把 `glm`/`qwen` 等厂商缩写整体大写：`glm-5.4` → **GLM-5.4**、
  `kimi-k3.1-pro` → **Kimi-K3.1-Pro**、`qwen4-max` → **Qwen4-Max**。
- 同步（`apply: true`）时顺带**修正旧版本写下的名字**：只有 `name` 恰好等于旧规则
  产物的条目才会被改写，手工起的名字不受影响；报告里新增「改名 N 个」一行。
- 模型 id 本身一直是对的（`glm-5.4`），此问题只影响选择器里的显示名，不影响调用。

## 0.4.0

**移除误集成的宿主重启功能**，这个包回到只做一件事：刷新模型目录。

- 删除面板的「宿主重启」卡片、`/restart`、`/restart/schedule`、`/restart/cancel` 三条路由；
- 删除对 `dsh-restart-planner` 的运行时依赖（0.3.x 在未安装该包的 profile 里会报
  `Cannot find module 'dsh-restart-planner/core'`，整张卡红字）。需要重启宿主时用 `self_restart`；
- 面板入口从「维护」改名为「模型目录」，标题/副标题同步调整；
- 写入成功后新增提示：选择器有客户端缓存，关掉重开或刷新页面即可看到新 id；
- README 增加「安装与排障（实测记录）」：缺依赖红字、选择器缓存、401 准入、凭据优先级、profile 写错位置；
- `description` 与文档去掉 restart 表述。

## 0.3.1

- 工具 schema 改用 author 的 DSL（`required` 标记），修复宿主较新版本下的工具注册告警。

## 0.3.0

- Web 面板：模型目录卡 + 宿主重启卡（后者于 0.4.0 移除）。

## 0.2.0

- 初次发布：`sync_model_catalog` 工具，dry run / apply / prune。
