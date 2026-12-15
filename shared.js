/**
 * dsh-qwen-catalog-sync — Web 面板宿主半身的公共件
 *
 * 路由准入、JSON 收发、profile 目录定位、restart-planner 懒加载。
 * web-ui.js（模型目录卡）与 self-update.js（DSH 更新卡）共用，
 * 保证两条路由族的准入与重启语义完全一致。
 *
 * @module dsh-qwen-catalog-sync/shared
 */

import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** 面板调用的接口前缀。 */
export const PREFIX = '/dsh-qwen-catalog';

/** 请求体上限：几个布尔加一个版本号，64KB 足够，也挡住误发的大包。 */
export const MAX_BODY_BYTES = 64 * 1024;

/** 面板触发重启的默认排程：短延迟，等本轮回复/日志落盘。 */
export const UI_RESTART = { delaySeconds: 3, quietSeconds: 1, maxWaitSeconds: 30 };

export function sendJson(response, status, value) {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  response.end(body);
}

export async function readJsonBody(request) {
  const chunks = [];
  let size = 0;
  // Node 的 IncomingMessage.iterator({destroyOnReturn:false}) 让提前 return/throw 时不销毁
  // socket，这样上层能先把 413/400 响应写回去；老对象没有 iterator 就退回直接迭代。
  const iterable = typeof request?.iterator === 'function' ? request.iterator({ destroyOnReturn: false }) : request;
  for await (const chunk of iterable) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      // 不销毁 socket：交给上层先写 413 响应，再由 wrap 调用 request.resume() 排空。
      const error = new Error('请求体过大');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (text === '') return {};
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    const error = new Error('请求体不是合法 JSON');
    error.statusCode = 400;
    throw error;
  }
  return value !== null && typeof value === 'object' ? value : {};
}

/**
 * 跑一遍宿主的请求准入。
 *
 * 0.2.x：`connection` 服务带 `requestRejection`，它就是宿主自己 API 用的那道门
 * （token / cookie / Origin / Host）。
 * 0.3+：`requestRejection` 已移除，鉴权改由 webServer 路由的 `auth` 策略在调用
 * handler 之前完成（默认 `required`，走 token cookie）。这时只要 `connection`
 * 服务在，就说明是 0.3+ 新宿主，放行给 webServer 自己判。
 * 极老宿主拿不到 `connection` 服务时才退回只认 loopback + 同源。
 */
export function rejectionOf(ctx, request) {
  const connection = typeof ctx.get === 'function' ? ctx.get('connection') : undefined;
  const gate = connection?.requestRejection;
  if (typeof gate === 'function') {
    try {
      const status = gate.call(connection, request);
      if (status !== undefined) return status;
      return undefined;
    } catch {
      return 403;
    }
  }
  if (connection !== undefined) return undefined;
  const host = String(request.headers.host ?? '');
  const authority = host.replace(/:\d+$/, '').toLowerCase();
  const loopback = authority === '127.0.0.1' || authority === 'localhost' || authority === '[::1]' || authority === '::1';
  if (!loopback) return 403;
  const origin = request.headers.origin;
  if (origin === 'null') return 403;
  if (origin !== undefined) {
    try {
      if (new URL(origin).host !== host) return 403;
    } catch {
      return 403;
    }
  }
  const site = String(request.headers['sec-fetch-site'] ?? '').toLowerCase();
  if (site === 'cross-site') return 403;
  return undefined;
}

/** profile 目录：patch 文件所在目录（settings 的 documentPath）。 */
export function profileDirOf(ctx) {
  const documentPath = ctx?.settings?.documentPath;
  if (typeof documentPath === 'string' && documentPath !== '') return dirname(documentPath);
  const home = process.env.DSH_HOME ?? join(homedir(), '.dsh');
  return join(home, 'profiles', 'web');
}

/**
 * 懒加载 dsh-restart-planner 的宿主实现（它装在 profile 的 node_modules 里）。
 * 可选依赖：没装就抛错，由调用方降级成「请手动重启」提示，绝不让整张卡报错。
 */
let plannerCache;
export async function restartPlanner(ctx) {
  if (plannerCache !== undefined) return plannerCache;
  const dir = profileDirOf(ctx);
  const require = createRequire(join(dir, 'package.json'));
  const corePath = require.resolve('dsh-restart-planner/core');
  const planPath = require.resolve('dsh-restart-planner/plan');
  const [core, plan] = await Promise.all([
    import(pathToFileURL(corePath).href),
    import(pathToFileURL(planPath).href),
  ]);
  plannerCache = { core, plan };
  return plannerCache;
}

/** restart-planner 的公共选项：状态目录、会话根、体检地址、调用方 pid。 */
export function plannerOptions(ctx, plan, port) {
  return {
    stateDir: plan.resolveStateDir(process.env, homedir()),
    sessionRoot: plan.resolveSessionRoot(process.env, homedir()),
    healthUrl: `http://127.0.0.1:${port}/`,
    callerPid: process.pid,
    config: { ...plan.DEFAULTS },
  };
}
