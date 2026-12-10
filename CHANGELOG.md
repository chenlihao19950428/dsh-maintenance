# Changelog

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
