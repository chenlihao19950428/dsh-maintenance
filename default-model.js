/**
 * dsh-qwen-catalog-sync — 默认模型（agent-default-model）维护
 *
 * 在刷新模型目录的基础上，允许显式读取/设置 DSH 的全局默认模型选择：
 * provider + model + reasoningEffort。写入走宿主自己的 agentDefaultModel 服务
 * 的 saveSelection，与设置页/会话选择器保存默认值是同一条路径（改完热生效）。
 *
 * @module dsh-qwen-catalog-sync/default-model
 */

import { PREFIX, readJsonBody } from './shared.js';

function statusError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

/** 宿主默认模型服务（@deepseek-ai/dsh-agent-default-model 提供）。 */
function defaultModelService(ctx) {
  const service =
    typeof ctx?.get === 'function' ? ctx.get('agentDefaultModel') : undefined;
  return service &&
    typeof service.currentSelection === 'function' &&
    typeof service.saveSelection === 'function'
    ? service
    : undefined;
}

/** 当前全局默认模型选择（读不到返回 null）。 */
export function currentDefault(ctx) {
  try {
    const service = defaultModelService(ctx);
    if (service === undefined) return null;
    const selection = service.currentSelection();
    return normalizeSelection(selection);
  } catch {
    return null;
  }
}

function normalizeSelection(value) {
  if (!value || typeof value.provider !== 'string' || typeof value.model !== 'string') return null;
  return {
    provider: value.provider,
    model: value.model,
    ...(typeof value.reasoningEffort === 'string' && value.reasoningEffort !== ''
      ? { reasoningEffort: value.reasoningEffort }
      : {}),
  };
}

/** 读取当前可选模型目录（provider → models → reasoning efforts）。 */
export async function readModelCatalog(ctx) {
  const llm = ctx?.llm;
  if (!llm || typeof llm.listProviders !== 'function' || typeof llm.listModels !== 'function') {
    throw statusError('宿主没有 llm 服务，无法读取模型目录', 501);
  }
  let providers = [];
  try {
    providers = llm.listProviders();
  } catch (error) {
    throw statusError(error instanceof Error ? error.message : String(error), 500);
  }
  const catalog = await Promise.all(
    (providers ?? []).map(async (provider) => {
      try {
        const models = await llm.listModels(provider.id);
        const entries = await Promise.all(
          (models ?? []).map(async (model) => {
            let resolved;
            if (typeof llm.resolveModelInfo === 'function') {
              try {
                resolved = await llm.resolveModelInfo(provider.id, model.id);
              } catch {
                resolved = undefined;
              }
            }
            const reasoning = resolved?.reasoning;
            return {
              id: model.id,
              name: typeof model.name === 'string' && model.name !== '' ? model.name : model.id,
              ...(reasoning === undefined
                ? {}
                : {
                    reasoning: {
                      efforts: (reasoning.efforts ?? []).map((effort) => ({
                        id: effort.id,
                        name: typeof effort.name === 'string' && effort.name !== '' ? effort.name : effort.id,
                      })),
                      ...(typeof reasoning.defaultEffort === 'string'
                        ? { defaultEffort: reasoning.defaultEffort }
                        : {}),
                    },
                  }),
            };
          }),
        );
        return entries.length > 0
          ? { id: provider.id, name: provider.name ?? provider.id, models: entries }
          : null;
      } catch (error) {
        return {
          failure: {
            id: provider.id,
            name: provider.name ?? provider.id,
            message: error instanceof Error ? error.message : String(error),
          },
        };
      }
    }),
  );
  const groups = catalog.filter((row) => row !== null && row.failure === undefined);
  const failures = catalog.flatMap((row) => (row && row.failure ? [row.failure] : []));
  return { groups, failures };
}

/**
 * 校验一个默认模型选择（不写入）。
 * @param {object} ctx host context
 * @param {{provider?: string, model?: string, reasoningEffort?: string}} input
 * @returns {Promise<{selection: object, previous: object|null}>}
 */
export async function resolveDefaultSelection(ctx, input) {
  const service = defaultModelService(ctx);
  if (service === undefined) {
    throw statusError('宿主未提供 agentDefaultModel 服务，无法设置默认模型（需要 @deepseek-ai/dsh-agent-default-model）', 501);
  }
  const provider = typeof input?.provider === 'string' ? input.provider.trim() : '';
  const model = typeof input?.model === 'string' ? input.model.trim() : '';
  if (provider === '' || model === '') throw statusError('provider 和 model 不能为空', 400);
  if (input?.reasoningEffort !== undefined && typeof input.reasoningEffort !== 'string') {
    throw statusError('reasoningEffort 必须是字符串', 400);
  }
  const effortInput = typeof input?.reasoningEffort === 'string' ? input.reasoningEffort.trim() : '';
  const requested = effortInput === '' ? undefined : effortInput;

  const llm = ctx?.llm;
  if (!llm || typeof llm.resolveCallConfig !== 'function') {
    throw statusError('宿主没有 llm 服务，无法校验模型', 501);
  }
  // 必须是当前可选目录里的模型，避免把拼错的 id 写成默认模型。
  if (typeof llm.isModelInCatalog === 'function') {
    let listed;
    try {
      listed = await llm.isModelInCatalog(provider, model);
    } catch (error) {
      throw statusError(error instanceof Error ? error.message : String(error), 400);
    }
    if (!listed) {
      throw statusError(`模型 ${provider} / ${model} 不在当前可选择的模型目录里，请先刷新模型目录`, 400);
    }
  }
  let resolved;
  try {
    resolved = await llm.resolveCallConfig({
      provider,
      model,
      ...(requested === undefined ? {} : { reasoningEffort: requested }),
    });
  } catch (error) {
    throw statusError(error instanceof Error ? error.message : String(error), 400);
  }
  const effort = typeof resolved?.reasoningEffort === 'string' ? resolved.reasoningEffort : undefined;
  return {
    selection: {
      provider,
      model,
      ...(effort === undefined ? {} : { reasoningEffort: effort }),
    },
    previous: currentDefault(ctx),
  };
}

/**
 * 保存默认模型选择（写回 profile 配置并热生效）。
 * @param {object} ctx host context
 * @param {{provider?: string, model?: string, reasoningEffort?: string}} input
 */
export async function saveDefaultSelection(ctx, input) {
  const { selection, previous } = await resolveDefaultSelection(ctx, input);
  const service = defaultModelService(ctx);
  await service.saveSelection(selection);
  const saved = currentDefault(ctx);
  if (saved === null) {
    throw statusError('默认模型写入后无法读回，请检查 profile 配置或 agentDefaultModel 服务', 500);
  }
  if (
    saved.provider !== selection.provider ||
    saved.model !== selection.model ||
    (saved.reasoningEffort ?? '') !== (selection.reasoningEffort ?? '')
  ) {
    throw statusError('默认模型写入后没有生效，请检查 profile 配置或 configEditor 是否可用', 500);
  }
  return { ok: true, selection: saved, previous };
}

function renderDefaultReport(value) {
  if (value.ok !== true) return `设置默认模型失败：${value.error ?? '未知错误'}`;
  const s = value.selection ?? {};
  const effort = s.reasoningEffort ? `，思考强度 ${s.reasoningEffort}` : '';
  const verb = value.dryRun ? '预览（未写入）' : '已设为默认';
  const prev = value.previous
    ? `（之前：${value.previous.provider}/${value.previous.model}${
        value.previous.reasoningEffort ? `，${value.previous.reasoningEffort}` : ''
      }）`
    : '';
  return `${verb}：${s.provider}/${s.model}${effort}${prev}。新建会话生效；当前会话的模型不变。`;
}

/** 给工具输出用：返回一行可读报告。 */
export function defaultModelReport(value) {
  return renderDefaultReport(value ?? {});
}

/**
 * 挂载 Web 路由：GET /default、POST /default/set。
 * @param {object} ctx host context
 * @param {object} scope cordis scope
 * @param {object} server webServer service
 * @param {(method: string, handler: Function) => Function} wrap auth/method wrapper
 */
export function mountDefaultModel(ctx, scope, server, wrap) {
  const routes = [
    {
      kind: 'exact',
      path: `${PREFIX}/default`,
      handler: wrap('GET', async () => {
        const current = currentDefault(ctx);
        const { groups, failures } = await readModelCatalog(ctx);
        return {
          ok: true,
          current,
          groups,
          failures,
          supported: defaultModelService(ctx) !== undefined,
        };
      }),
    },
    {
      kind: 'exact',
      path: `${PREFIX}/default/set`,
      handler: wrap('POST', async (request) => {
        const body = await readJsonBody(request);
        return saveDefaultSelection(ctx, body);
      }),
    },
  ];
  for (const route of routes) {
    if (typeof scope.effect === 'function') scope.effect(() => server.register(route));
    else server.register(route);
  }
}
