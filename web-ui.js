/**
 * dsh-maintenance — Web 面板的宿主半身
 *
 * 浏览器里那块面板有两张卡：「DSH 更新」（self-update.js）与「模型目录」。
 * 模型目录按钮背后是这里的两条路由 —— 它们跟工具走同一套实现（runSync），
 * 所以面板和工具两条路的语义一致，不会各写一份。
 *
 * 为什么自己注册 HTTP 路由而不是用 ctx.remote：remote 只暴露核心服务的方法，
 * 插件的自定义能力没有 RPC 出口；webServer.register 是宿主公开的扩展点。
 *
 * 重启宿主经 restart-planner 懒加载（shared.js）：它是可选依赖，没装就降级成
 * 手动重启提示，绝不让整张卡报错（0.3.x 曾因此红字，0.4.0 移除，0.5.0 以
 * 可选方式接回，只服务 DSH 升级后的重启）。
 *
 * @module dsh-maintenance/web-ui
 */

import {
  PREFIX,
  UI_RESTART,
  rejectionOf,
  sendJson,
  readJsonBody,
  restartPlanner,
  plannerOptions,
} from './shared.js';
import { mountSelfUpdate, hostEnv } from './self-update.js';
import { mountDefaultModel } from './default-model.js';

/** 本地已登记的模型 id（只读，给面板显示"本地 N 个"）。 */
function localModels(ctx, settingsNs, provider) {
  try {
    const descriptor = ctx.settings.describe().find((row) => row.ns === settingsNs);
    const list = descriptor?.value?.providers?.[provider]?.models;
    if (!Array.isArray(list)) return [];
    return list.map((entry) => (typeof entry === 'string' ? entry : entry?.id)).filter((id) => typeof id === 'string');
  } catch {
    return [];
  }
}

/**
 * 在 Web 宿主上挂载面板路由。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx 宿主上下文
 * @param {(options: {apply?: boolean, prune?: boolean, provider?: string}) => Promise<object>} runSync
 * @param {object[]|(() => object[])} targets 已配置的同步目标（数组或取数组的函数）
 */
export function mountWebUi(ctx, runSync, targets) {
  const targetsNow = () => (typeof targets === 'function' ? targets() : targets);
  if (typeof ctx.inject !== 'function') return;
  ctx.inject(['webServer'], (scope) => {
    const server = scope.webServer;
    if (server === undefined || typeof server.register !== 'function') return;
    const port = () => server.port ?? Number(process.env.PORT ?? 0);

    /** 每条路由都先过准入，再看方法。 */
    const wrap = (method, handler) => async (request, response) => {
      const rejected = rejectionOf(ctx, request);
      if (rejected !== undefined) {
        sendJson(response, rejected, { ok: false, error: '需要先登录 DSH / not admitted' });
        return;
      }
      if (request.method !== method) {
        response.writeHead(405, { allow: method });
        response.end();
        return;
      }
      try {
        const value = await handler(request, response);
        if (value !== undefined && !response.writableEnded) sendJson(response, 200, value);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const status = error?.statusCode ?? 500;
        if (!response.writableEnded && !response.destroyed) sendJson(response, status, { ok: false, error: message });
        // 413 等提前中止读体的场景：响应已发出，排空剩余请求体，避免 socket 被重置导致客户端收不到 413。
        if (!request.complete && typeof request.resume === 'function') request.resume();
      }
    };

    // 宿主能力判定只算一次：它决定这张面板里有几张卡（DSH 更新 / 宿主重启）。
    // 重启卡只在 Web 服务端（非桌面端、非 Windows）且装了 restart-planner 时出现；
    // Windows/桌面端退出重进即可，不提供重启卡。
    const env = hostEnv();
    const restartAllowed = !env.desktop && env.platform !== 'win32';
    // 宿主重启能力：懒加载 restart-planner 判一次，没装就整张卡不出现（别让人点了才报错）。
    // 懒解析放在首次调用 /platform 时做，失败缓存成 false，不影响面板其余部分。
    let restartCapable = null;
    const canRestart = async () => {
      if (restartCapable === null) {
        try { await restartPlanner(ctx); restartCapable = true; } catch { restartCapable = false; }
      }
      return restartCapable;
    };

    const routes = [
      {
        // 能力探测：客户端先问这里，再决定画哪些卡。所有平台都有这条，
        // 于是非 Web 宿主上「维护」面板只剩模型目录，不会出现点了才报错的卡。
        kind: 'exact',
        path: `${PREFIX}/platform`,
        handler: wrap('GET', async () => ({
          ok: true,
          platform: process.platform,
          profile: process.env.DSH_PROFILE ?? null,
          desktop: env.desktop,
          // DSH 本体更新只在「服务端 npm 托管」宿主上可用（桌面端自带更新器）。
          dshUpdate: env.ok,
          dshUpdateReason: env.ok ? null : env.reason,
          // 宿主重启依赖 restart-planner 的能力，装在任意平台都可能有。
          restartRoute: restartAllowed ? await canRestart() : false,
        })),
      },
      {
        kind: 'exact',
        path: `${PREFIX}/status`,
        handler: wrap('GET', async () => ({
          ok: true,
          pid: process.pid,
          uptimeSeconds: Math.round(process.uptime()),
          targets: targetsNow().map((target) => ({
            provider: target.provider,
            settingsNs: target.settingsNs ?? 'llm-pi-ai',
            local: localModels(ctx, target.settingsNs ?? 'llm-pi-ai', target.provider),
          })),
        })),
      },
      {
        kind: 'exact',
        path: `${PREFIX}/sync`,
        handler: wrap('POST', async (request) => {
          const body = await readJsonBody(request);
          return runSync({
            apply: body.apply === true,
            prune: body.prune === true,
            provider: typeof body.provider === 'string' && body.provider.trim() !== '' ? body.provider.trim() : undefined,
          });
        }),
      },
      {
        kind: 'exact',
        path: `${PREFIX}/restart`,
        handler: wrap('GET', async () => {
          const { core, plan } = await restartPlanner(ctx);
          const status = await core.collectStatus(plannerOptions(ctx, plan, port()));
          return {
            ok: true,
            self: status.self,
            plan: status.plan ?? null,
            planError: status.planError ?? null,
            pending: status.pending ?? null,
            last: status.last ?? null,
            stateDir: status.stateDir,
          };
        }),
      },
      {
        kind: 'exact',
        path: `${PREFIX}/restart/schedule`,
        handler: wrap('POST', async (request) => {
          const body = await readJsonBody(request);
          const delay = Number.isFinite(Number(body.delaySeconds)) ? Math.max(0, Math.round(Number(body.delaySeconds))) : UI_RESTART.delaySeconds;
          const { core, plan } = await restartPlanner(ctx);
          const result = await core.scheduleRestart({
            ...plannerOptions(ctx, plan, port()),
            schedule: {
              delaySeconds: delay,
              quietSeconds: UI_RESTART.quietSeconds,
              maxWaitSeconds: UI_RESTART.maxWaitSeconds,
              reason: typeof body.reason === 'string' ? body.reason : 'Web 面板手动重启',
            },
            dryRun: body.dryRun === true,
          });
          return {
            ok: true,
            id: result.id,
            helperPid: result.helperPid ?? null,
            schedule: result.schedule ?? null,
            plan: result.plan ?? null,
          };
        }),
      },
      {
        kind: 'exact',
        path: `${PREFIX}/restart/cancel`,
        handler: wrap('POST', async () => {
          const { core, plan } = await restartPlanner(ctx);
          const result = await core.cancelPending(plannerOptions(ctx, plan, port()));
          return { ok: result.ok === true, ...result };
        }),
      },
    ];

    for (const route of routes) {
      if (typeof scope.effect === 'function') scope.effect(() => server.register(route));
      else server.register(route);
    }

    // 「DSH 更新」卡：同一准入、同一注册方式；非服务端 npm 宿主上整组路由不注册。
    mountSelfUpdate(ctx, scope, server, wrap, port, env);
    // 「默认模型」卡：读可选模型目录 + 显式设置默认 provider/model/思考强度。
    mountDefaultModel(ctx, scope, server, wrap);
  });
}
