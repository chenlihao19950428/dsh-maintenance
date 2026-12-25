window.__ModuleLoader__.load({
  id: 'dsh-maintenance',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    /** 面板 id，同时也是 sidebar 行的 id 和 main 面板的 key。 */
    const PANEL_ID = 'qwen-catalog-sync';
    /** 宿主半身（web-ui.js）注册的路由前缀。 */
    const API = '/dsh-qwen-catalog';

    /**
     * 路由按 document.baseURI 解析，不写死根绝对路径：DSH Web 既可能挂在
     * `/`（dsh.startroot.cn），也可能挂在 `/dsh/`（门户反代）下，根绝对路径
     * 在后者会打到反代外面去。参考 dshmarket 的 api() 做法。
     */
    function routePath(path) {
      const relative = path.replace(/^\/+/, '');
      if (typeof document === 'undefined' || document.baseURI === undefined) return `/${relative}`;
      const url = new URL(relative, document.baseURI);
      // 保留查询串（例如 /update/status?force=1），否则「检查更新」无法绕过宿主缓存。
      return url.pathname + url.search;
    }

    /**
     * 调宿主路由。`credentials: 'same-origin'` 必须带上：这条路走的是宿主的
     * token/cookie 准入，不带 cookie 会被 401。
     */
    async function call(path, options) {
      const init = { credentials: 'same-origin', ...options };
      if (init.body !== undefined) {
        init.headers = { 'content-type': 'application/json', ...(init.headers ?? {}) };
        init.body = typeof init.body === 'string' ? init.body : JSON.stringify(init.body);
      }
      const response = await fetch(routePath(`${API}${path}`), init);
      const text = await response.text();
      let value;
      try {
        value = text === '' ? {} : JSON.parse(text);
      } catch {
        value = { ok: false, error: text.slice(0, 300) };
      }
      if (!response.ok && value.ok !== false) {
        value = { ok: false, error: value.error ?? `HTTP ${response.status}` };
      }
      return value;
    }

    function compact(seconds) {
      const total = Math.max(0, Math.round(Number(seconds) || 0));
      const day = Math.floor(total / 86400);
      const hour = Math.floor((total % 86400) / 3600);
      const minute = Math.floor((total % 3600) / 60);
      if (day > 0) return `${day} 天 ${hour} 小时`;
      if (hour > 0) return `${hour} 小时 ${minute} 分`;
      if (minute > 0) return `${minute} 分`;
      return `${total} 秒`;
    }

    const css = `
      .mcs-root { display: flex; flex-direction: column; height: 100%; min-height: 0; color: inherit; font-family: var(--font-sans, inherit); }
      .mcs-top { flex: none; border-bottom: 1px solid color-mix(in srgb, currentColor 10%, transparent); background: color-mix(in srgb, currentColor 1.5%, transparent); }
      .mcs-inner { width: 100%; max-width: 960px; margin: 0 auto; padding: 22px 28px 0; box-sizing: border-box; }
      .mcs-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
      .mcs-body .mcs-inner { padding-top: 24px; padding-bottom: 72px; }
      .mcs-head { display: flex; align-items: baseline; gap: 12px; margin: 0 0 4px; }
      .mcs-title { font-size: 22px; font-weight: 650; margin: 0; }
      .mcs-sub { font-size: 13px; opacity: .6; margin: 0; line-height: 1.6; }
      .mcs-tabs { display: flex; gap: 4px; margin-top: 18px; }
      .mcs-tab { font: inherit; font-size: 13px; line-height: 1; padding: 10px 14px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: inherit; opacity: .6; cursor: pointer; border-radius: 8px 8px 0 0; }
      .mcs-tab:hover { opacity: .85; background: color-mix(in srgb, currentColor 6%, transparent); }
      .mcs-tab-active { opacity: 1; font-weight: 600; border-bottom-color: #3b82f6; }
      .mcs-card { border: 1px solid color-mix(in srgb, currentColor 14%, transparent); border-radius: 14px; padding: 20px 22px; margin-bottom: 18px; background: color-mix(in srgb, currentColor 2%, transparent); }
      .mcs-card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
      .mcs-card-title { font-size: 15px; font-weight: 600; margin: 0; }
      .mcs-meta { font-size: 12.5px; opacity: .65; line-height: 1.7; margin: 6px 0 0; }
      .mcs-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 12px; }
      .mcs-btn { font: inherit; font-size: 13px; line-height: 1; padding: 8px 13px; border-radius: 8px; cursor: pointer; color: inherit;
        border: 1px solid color-mix(in srgb, currentColor 20%, transparent); background: transparent; transition: background .15s; }
      .mcs-btn:hover:not(:disabled) { background: color-mix(in srgb, currentColor 8%, transparent); }
      .mcs-btn:disabled { opacity: .45; cursor: default; }
      .mcs-btn-primary { background: #3b82f6; border-color: #3b82f6; color: #fff; }
      .mcs-btn-primary:hover:not(:disabled) { background: #2f6fe0; }
      .mcs-btn-danger { border-color: color-mix(in srgb, #ef4444 55%, transparent); color: #ef4444; }
      .mcs-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, #ef4444 10%, transparent); }
      .mcs-pill { display: inline-block; font-size: 11.5px; padding: 3px 8px; border-radius: 999px; border: 1px solid color-mix(in srgb, currentColor 18%, transparent); opacity: .85; }
      .mcs-ok { color: #16a34a; }
      .mcs-hint { color: #2563eb; }
      .mcs-err { color: #dc2626; }
      .mcs-pre { margin: 10px 0 0; padding: 10px 12px; border-radius: 8px; font-size: 12.5px; line-height: 1.65; white-space: pre-wrap; word-break: break-word;
        background: color-mix(in srgb, currentColor 5%, transparent); font-family: var(--font-mono, ui-monospace, monospace); }
      .mcs-code { font-family: var(--font-mono, ui-monospace, monospace); font-size: 12px; opacity: .8; }
      .mcs-details summary { cursor: pointer; font-size: 12.5px; opacity: .7; margin-top: 8px; }
      .mcs-list { columns: 2; column-gap: 20px; font-family: var(--font-mono, ui-monospace, monospace); font-size: 12px; opacity: .75; margin: 6px 0 0; padding-left: 18px; }
      .mcs-busy { font-size: 12.5px; opacity: .7; }
      .mcs-warn { color: #d97706; }
      .mcs-ver { font-size: 14px; font-weight: 600; }
      .mcs-steps { list-style: none; margin: 10px 0 0; padding: 0; font-size: 12.5px; line-height: 1.9; font-family: var(--font-mono, ui-monospace, monospace); }
      .mcs-step-detail { margin: 2px 0 6px; padding: 6px 10px; border-radius: 6px; font-size: 12px; white-space: pre-wrap; word-break: break-word; background: color-mix(in srgb, currentColor 5%, transparent); }
      .mcs-notes { max-height: 320px; overflow: auto; }
      .mcs-form { display: flex; flex-wrap: wrap; gap: 12px 16px; margin-top: 12px; }
      .mcs-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; min-width: 170px; flex: 1 1 170px; }
      .mcs-field > span { opacity: .65; }
      .mcs-select { font: inherit; font-size: 13px; padding: 7px 9px; border-radius: 8px; border: 1px solid color-mix(in srgb, currentColor 20%, transparent); background: transparent; color: inherit; max-width: 100%; }
      .mcs-select:disabled { opacity: .45; }
      @media (max-width: 640px) {
        .mcs-inner { padding-left: 16px; padding-right: 16px; }
        .mcs-card { padding: 16px; }
      }
    `;

    /** 侧边栏图标：齿轮 + 刷新箭头，跟常见"维护"入口贴近。 */
    function MaintenanceIcon(owner) {
      const size = owner?.size ?? 16;
      return h(
        'svg',
        { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, style: { display: 'block' } },
        h('path', { d: 'M4 7h9M4 12h16M4 17h9' }),
        h('path', { d: 'M17.5 5.5a2.5 2.5 0 1 0 2.4 3.2M19.9 8.7l1.4 1.1' }),
      );
    }

    function Card(props) {
      return h(
        'section',
        { className: 'mcs-card' },
        h('div', { className: 'mcs-card-head' }, h('h2', { className: 'mcs-card-title' }, props.title), props.aside ?? null),
        props.children,
      );
    }

    /** 把一次同步结果渲染成给人看的几行字。 */
    function syncLines(value) {
      if (value === null) return [];
      if (value.ok === false && (value.targets ?? []).length === 0) return [`失败：${value.error ?? '未知错误'}`];
      const lines = [];
      for (const row of value.targets ?? []) {
        if (row.error) {
          lines.push(`✗ ${row.provider}：${row.error}`);
          continue;
        }
        const head = `${row.provider}：远端 ${row.total} 个模型`;
        if (!row.changed) {
          lines.push(`✓ ${head}，本地已是最新`);
          continue;
        }
        const verb = row.applied ? '已写入并热生效' : '预览（未写入）';
        lines.push(`${row.applied ? '＋' : '·'} ${head}，新增 ${row.added.length} / 移除 ${row.pruned.length} —— ${verb}`);
        for (const item of row.added) lines.push(`    ${item.id}${item.fromCatalog ? '（目录已知）' : ''}`);
        for (const item of row.pruned) lines.push(`    移除 ${item.id}`);
        for (const item of row.skipped) lines.push(`    跳过 ${item.id}：${item.reason}`);
      }
      return lines;
    }

    function CatalogCard(props) {
      const [status, setStatus] = React.useState(null);
      const [result, setResult] = React.useState(null);
      const [busy, setBusy] = React.useState('');
      const [error, setError] = React.useState('');
      const mountedRef = React.useRef(true);

      const loadStatus = React.useCallback(async () => {
        try {
          const value = await call('/status');
          if (mountedRef.current) setStatus(value);
        } catch (err) {
          if (mountedRef.current) setError(String(err?.message ?? err));
        }
      }, []);

      React.useEffect(() => {
        mountedRef.current = true;
        void loadStatus();
        return () => { mountedRef.current = false; };
      }, [loadStatus]);

      const run = async (apply) => {
        setBusy(apply ? 'apply' : 'preview');
        setError('');
        try {
          const value = await call('/sync', { method: 'POST', body: { apply } });
          if (!mountedRef.current) return;
          setResult(value);
          if (value.ok === true) {
            await loadStatus();
            const changedNow = (value.targets ?? []).some(
              (row) =>
                row.applied === true &&
                (row.added?.length ?? 0) + (row.pruned?.length ?? 0) + (row.renamed?.length ?? 0) > 0,
            );
            if (changedNow && typeof props?.onSynced === 'function') props.onSynced();
          }
        } catch (err) {
          if (mountedRef.current) setError(String(err?.message ?? err));
        } finally {
          if (mountedRef.current) setBusy('');
        }
      };

      const targets = status?.targets ?? [];
      const appliedChanged = (result?.targets ?? []).some(
        (row) =>
          row.applied === true &&
          (row.added?.length ?? 0) + (row.pruned?.length ?? 0) + (row.renamed?.length ?? 0) > 0,
      );
      return h(
        Card,
        {
          title: '模型目录',
          aside: h('span', { className: 'mcs-pill' }, 'qwen token plan'),
        },
        h(
          'p',
          { className: 'mcs-meta' },
          '上游 /models 里有、本地配置里没有的模型，点一下就登记进选择器（写回 profile 配置，立即生效，不用重启）。新模型会先发一次最小请求探活，图片/视频/音频模型自动跳过。',
        ),
        targets.length === 0
          ? h('p', { className: 'mcs-meta' }, status === null ? '读取中…' : '这个 profile 没有配置同步目标。')
          : targets.map((target) =>
              h(
                'div',
                { key: target.provider, style: { marginTop: 10 } },
                h(
                  'div',
                  { style: { fontSize: 13, display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' } },
                  h('strong', null, target.provider),
                  h('span', { className: 'mcs-meta', style: { margin: 0 } }, `本地已登记 ${target.local.length} 个`),
                ),
                target.local.length > 0
                  ? h(
                      'details',
                      { className: 'mcs-details' },
                      h('summary', null, '查看已登记模型'),
                      h('ul', { className: 'mcs-list' }, target.local.map((id) => h('li', { key: id }, id))),
                    )
                  : null,
              ),
            ),
        h(
          'div',
          { className: 'mcs-row' },
          h(
            'button',
            { className: 'mcs-btn', disabled: busy !== '', onClick: () => void run(false) },
            busy === 'preview' ? '检查中…' : '检查是否有新模型',
          ),
          h(
            'button',
            { className: 'mcs-btn mcs-btn-primary', disabled: busy !== '', onClick: () => void run(true) },
            busy === 'apply' ? '刷新中…' : '刷新模型目录',
          ),
          h('button', { className: 'mcs-btn', disabled: busy !== '', onClick: () => void loadStatus() }, '重新读取'),
        ),
        error !== '' ? h('p', { className: 'mcs-meta mcs-err' }, error) : null,
        appliedChanged
          ? h(
              'p',
              { className: 'mcs-meta mcs-hint' },
              '已写回 profile 配置并热生效。如果模型选择器里暂时还没出现，关掉再打开一次选择器菜单，或刷新本页。',
            )
          : null,
        result !== null ? h('pre', { className: 'mcs-pre' }, syncLines(result).join('\n')) : null,
      );
    }

    /** 「默认模型」卡：显式指定新会话的默认 provider / 模型 / 思考强度。 */
    function DefaultModelCard({ version }) {
      const [status, setStatus] = React.useState(null);
      const [provider, setProvider] = React.useState('');
      const [model, setModel] = React.useState('');
      const [effort, setEffort] = React.useState('');
      const [busy, setBusy] = React.useState('');
      const [error, setError] = React.useState('');
      const [message, setMessage] = React.useState('');
      const mountedRef = React.useRef(true);

      const applyStatus = React.useCallback((value) => {
        const groups = value?.groups ?? [];
        const current = value?.current ?? null;
        const group = groups.find((g) => g.id === current?.provider) ?? groups[0];
        const modelRow =
          group?.models?.find((m) => m.id === current?.model) ?? group?.models?.[0];
        const efforts = modelRow?.reasoning?.efforts ?? [];
        const wanted =
          group && current?.provider === group.id && modelRow?.id === current?.model
            ? current?.reasoningEffort
            : undefined;
        const next = wanted ?? modelRow?.reasoning?.defaultEffort ?? efforts[0]?.id ?? '';
        setProvider(group?.id ?? '');
        setModel(modelRow?.id ?? '');
        setEffort(efforts.some((e) => e.id === next) ? next : (efforts[0]?.id ?? ''));
      }, []);

      const loadStatus = React.useCallback(async () => {
        setBusy('load');
        setError('');
        try {
          const value = await call('/default');
          if (!mountedRef.current) return;
          if (value.ok !== true) {
            setError(value.error ?? '读取默认模型失败');
            setStatus(value);
            return;
          }
          setStatus(value);
          applyStatus(value);
        } catch (err) {
          if (mountedRef.current) setError(String(err?.message ?? err));
        } finally {
          if (mountedRef.current) setBusy('');
        }
      }, [applyStatus]);

      React.useEffect(() => {
        mountedRef.current = true;
        void loadStatus();
        return () => { mountedRef.current = false; };
      }, [loadStatus, version]);

      const groups = status?.groups ?? [];
      const failures = status?.failures ?? [];
      const providerGroup = groups.find((g) => g.id === provider) ?? null;
      const modelRow = providerGroup?.models?.find((m) => m.id === model) ?? null;
      const efforts = modelRow?.reasoning?.efforts ?? [];

      const changeProvider = (nextProvider) => {
        const group = groups.find((g) => g.id === nextProvider);
        const first = group?.models?.[0];
        setProvider(nextProvider);
        setModel(first?.id ?? '');
        setEffort(first?.reasoning?.defaultEffort ?? first?.reasoning?.efforts?.[0]?.id ?? '');
        setMessage('');
      };

      const changeModel = (nextModel) => {
        const nextRow = providerGroup?.models?.find((m) => m.id === nextModel);
        setModel(nextModel);
        setEffort(nextRow?.reasoning?.defaultEffort ?? nextRow?.reasoning?.efforts?.[0]?.id ?? '');
        setMessage('');
      };

      const save = async () => {
        if (provider === '' || model === '') return;
        setBusy('save');
        setError('');
        setMessage('');
        try {
          const value = await call('/default/set', {
            method: 'POST',
            body: { provider, model, ...(effort === '' ? {} : { reasoningEffort: effort }) },
          });
          if (!mountedRef.current) return;
          if (value.ok !== true) {
            setError(value.error ?? '保存失败');
            return;
          }
          setStatus((prev) => (prev ? { ...prev, current: value.selection } : prev));
          setMessage(
            `已设为默认：${value.selection.provider} / ${value.selection.model}${
              value.selection.reasoningEffort ? `（思考强度 ${value.selection.reasoningEffort}）` : ''
            }。新建会话生效，当前会话不变。`,
          );
        } catch (err) {
          if (mountedRef.current) setError(String(err?.message ?? err));
        } finally {
          if (mountedRef.current) setBusy('');
        }
      };

      const current = status?.current ?? null;
      const readable = status !== null && status.ok === true && status.supported !== false;
      return h(
        Card,
        {
          title: '默认模型',
          aside: h('span', { className: 'mcs-pill' }, 'agent-default-model'),
        },
        h(
          'p',
          { className: 'mcs-meta' },
          '显式指定新会话的默认 provider、模型与思考强度。保存会写回 profile 配置并热生效；当前会话的模型不变，新建会话使用新的默认值。',
        ),
        status === null
          ? h('p', { className: 'mcs-meta' }, busy === 'load' ? '读取中…' : '暂无数据')
          : null,
        status !== null && status.ok === false
          ? h('p', { className: 'mcs-meta mcs-err' }, status.error ?? '读取失败')
          : null,
        status !== null && status.ok === true && status.supported === false
          ? h('p', { className: 'mcs-meta mcs-warn' }, '当前宿主没有 agentDefaultModel 服务，无法设置默认模型。')
          : null,
        current
          ? h(
              'p',
              { className: 'mcs-meta' },
              '当前默认：',
              h('span', { className: 'mcs-code' }, `${current.provider} / ${current.model}`),
              current.reasoningEffort ? ` · 思考强度 ${current.reasoningEffort}` : ' · 未设置思考强度',
            )
          : status !== null && status.ok === true
            ? h('p', { className: 'mcs-meta' }, '当前没有默认模型配置。')
            : null,
        readable && groups.length === 0
          ? h('p', { className: 'mcs-meta mcs-warn' }, '没有可用的模型目录：先在上面刷新模型目录。')
          : null,
        readable && groups.length > 0
          ? h(
              'div',
              { className: 'mcs-form' },
              h(
                'label',
                { className: 'mcs-field' },
                h('span', null, '提供方'),
                h(
                  'select',
                  {
                    className: 'mcs-select',
                    value: provider,
                    disabled: busy !== '',
                    onChange: (event) => changeProvider(event.target.value),
                  },
                  groups.map((group) =>
                    h('option', { key: group.id, value: group.id }, `${group.name}（${group.id}）`),
                  ),
                ),
              ),
              h(
                'label',
                { className: 'mcs-field' },
                h('span', null, '模型'),
                h(
                  'select',
                  {
                    className: 'mcs-select',
                    value: model,
                    disabled: busy !== '' || !providerGroup,
                    onChange: (event) => changeModel(event.target.value),
                  },
                  (providerGroup?.models ?? []).map((m) =>
                    h('option', { key: m.id, value: m.id }, `${m.name}（${m.id}）`),
                  ),
                ),
              ),
              h(
                'label',
                { className: 'mcs-field' },
                h('span', null, '思考强度'),
                h(
                  'select',
                  {
                    className: 'mcs-select',
                    value: effort,
                    disabled: busy !== '' || efforts.length === 0,
                    onChange: (event) => {
                      setEffort(event.target.value);
                      setMessage('');
                    },
                  },
                  efforts.length === 0
                    ? h('option', { value: '' }, '该模型不支持思考强度')
                    : efforts.map((e) => h('option', { key: e.id, value: e.id }, `${e.name}（${e.id}）`)),
                ),
              ),
            )
          : null,
        readable
          ? h(
              'div',
              { className: 'mcs-row' },
              h(
                'button',
                {
                  className: 'mcs-btn mcs-btn-primary',
                  disabled: busy !== '' || provider === '' || model === '',
                  onClick: () => void save(),
                },
                busy === 'save' ? '保存中…' : '设为默认',
              ),
              h(
                'button',
                { className: 'mcs-btn', disabled: busy !== '', onClick: () => void loadStatus() },
                busy === 'load' ? '读取中…' : '重新读取',
              ),
            )
          : null,
        error !== '' ? h('p', { className: 'mcs-meta mcs-err' }, error) : null,
        message !== '' ? h('p', { className: 'mcs-meta mcs-ok' }, message) : null,
        failures.length > 0
          ? h(
              'div',
              { className: 'mcs-meta mcs-warn' },
              h('div', null, '以下 provider 读取失败：'),
              failures.map((f) => h('div', { key: f.id }, `${f.name ?? f.id}：${f.message}`)),
            )
          : null,
      );
    }

    /** 「DSH 更新」卡：查新版本 → 看更新内容与兼容预检 → 确认后一键升级。 */
    /**
     * DSH 更新卡只在「服务端 npm 托管」的宿主上渲染：读到 /update/status 之前
     * 什么都不画（避免非 Web 宿主闪一下空卡）；宿主判定不支持（桌面端 / Windows
     * 等）时整卡消失，界面只剩模型目录卡，不用额外装插件。
     */
    function UpdateCard() {
      const env = React.useContext(ClientEnv);
      const [status, setStatus] = React.useState(null);
      const [unsupported, setUnsupported] = React.useState(false);
      /** null=还没探测完；true=RESTART_ROUTE 有这条路由。 */
      const [restartRoute, setRestartRoute] = React.useState(null);
      const [job, setJob] = React.useState(null);
      const [busy, setBusy] = React.useState('');
      const [error, setError] = React.useState('');
      const [confirm, setConfirm] = React.useState(0); // 0 无 / 1 常规确认 / 2 不兼容确认
      const [serverBlockers, setServerBlockers] = React.useState([]); // 409 带回的 blockers（可能为空数组＝预检不可用类风险）
      const [serverBlockersSet, setServerBlockersSet] = React.useState(false); // 409 是否明确给出了 blockers（含空数组）
      const pollRef = React.useRef(null);
      const mountedRef = React.useRef(true);
      const inFlightRef = React.useRef(false);

      const loadStatus = React.useCallback(async (force) => {
        if (!mountedRef.current) return;
        setBusy('check');
        setError('');
        try {
          // 能力探测由 Panel 统一做并 resolve 后才渲染本卡；这里不再重复请求。
          setUnsupported(env !== false && env.dshUpdate !== true);
          if (env !== false) setRestartRoute(env.restartRoute === true);
          const value = await call(`/update/status${force ? '?force=1' : ''}`);
          if (!mountedRef.current) return;
          if (value.ok === false) {
            // 失败不覆盖上次成功的 status；首次就失败时 status 保持 null。
            setError(value.error ?? '读取失败');
          } else {
            setStatus(value);
            setServerBlockers([]);
            setServerBlockersSet(false);
            setConfirm(0);
            setJob((prev) => (prev !== null && prev.state === 'interrupted' ? null : prev));
          }
        } catch (err) {
          if (mountedRef.current) setError(String(err?.message ?? err));
        } finally {
          if (mountedRef.current) setBusy('');
        }
      }, [env]);

      const stopPolling = React.useCallback(() => {
        if (pollRef.current !== null) { clearInterval(pollRef.current); pollRef.current = null; }
      }, []);

      const startPolling = React.useCallback(() => {
        if (pollRef.current !== null) return;
        pollRef.current = setInterval(async () => {
          if (inFlightRef.current) return; // 上一次请求未回则跳过本次，避免堆叠乱序
          inFlightRef.current = true;
          let timer = null;
          try {
            const value = await Promise.race([
              call('/update/progress'),
              new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 10000); }),
            ]);
            if (!mountedRef.current) return;
            const j = value.job ?? null;
            if (value.ok === false || j === null) {
              // job 是宿主内存态，重启后会消失：停轮询、靠 status 版本号变化判断升级完成；
              // 保留最后一次非空 job 视图，不抹掉成功/失败结果。
              // 本地合成的 running 降级为 interrupted，否则 effect 会据它重新点醒轮询，死循环。
              setJob((prev) => (prev !== null && prev.state === 'running' ? { ...prev, state: 'interrupted' } : prev));
              // status.job 可能还停在 running，一并清掉，避免宿主重启后按钮永久禁用。
              setStatus((prev) => (prev !== null && prev.job ? { ...prev, job: null } : prev));
              stopPolling();
              void loadStatus(false);
              return;
            }
            setJob(j);
            if (j.state !== 'running') { stopPolling(); void loadStatus(false); }
          } catch { /* 宿主重启间隙可能短暂失联（含 10s 无响应），继续轮询 */ }
          finally {
            if (timer !== null) clearTimeout(timer);
            inFlightRef.current = false;
          }
        }, 1500);
      }, [loadStatus, stopPolling]);

      React.useEffect(() => { void loadStatus(false); }, [loadStatus]);
      React.useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; stopPolling(); };
      }, [stopPolling]);
      React.useEffect(() => {
        if (status?.job?.state === 'running' || job?.state === 'running') startPolling();
      }, [status, job, startPolling]);

      const start = async (confirmBlockers) => {
        setBusy('start');
        setError('');
        setConfirm(0);
        try {
          const value = await call('/update/run', { method: 'POST', body: { confirmBlockers } });
          if (!mountedRef.current) return;
          if (value.ok === true && value.started !== false) {
            setServerBlockers([]);
            setServerBlockersSet(false);
            setJob({ state: 'running', version: value.version, steps: [], startedAt: new Date().toISOString(), restart: null, backupRoot: null, error: null });
            startPolling();
          } else if (Array.isArray(value.blockers)) {
            // 409：blockers 可能是空数组（兼容预检不可用类风险），同样要进二次确认。
            setServerBlockers(value.blockers);
            setServerBlockersSet(true);
            setConfirm(2);
            setError(value.error ?? '存在不兼容插件');
          } else {
            setError(value.error ?? '启动升级失败');
          }
        } catch (err) {
          if (mountedRef.current) setError(String(err?.message ?? err));
        } finally {
          if (mountedRef.current) setBusy('');
        }
      };

      const running = job?.state === 'running' || status?.job?.state === 'running';
      // 409 明确带回 blockers 时优先（含空数组），否则用 status 预检结果。
      const blockers = serverBlockersSet ? serverBlockers : (status?.compat?.blockers ?? []);
      const compatSkipped = status?.compat?.skipped ?? [];
      const skippedNote = compatSkipped.length > 0 ? `（${compatSkipped.length} 项无法判定已跳过）` : '';
      const latest = status?.latest ?? '';
      const publishedAt = (status?.recent ?? []).find((row) => row.version === latest)?.publishedAt ?? '';

      const stepIcon = (state) => (state === 'ok' ? '✓' : state === 'fail' ? '✗' : '⏳');

      const jobView = job === null ? null : h(
        'div',
        { style: { marginTop: 12 } },
        job.state === 'succeeded'
          ? h('p', { className: `mcs-meta ${job.restart?.scheduled === false ? 'mcs-warn' : 'mcs-ok'}`, style: { fontSize: 13 } },
              `已升级到 ${job.version}。${job.restart?.scheduled
                ? '宿主将在数秒后自动重启，稍后刷新本页即可。'
                : job.restart?.scheduled === false
                  ? `需手动重启：${job.restart?.hint ?? '请重启宿主使新版本生效。'}`
                  : (job.restart?.hint ?? '请重启宿主使新版本生效。')}`)
          : job.state === 'failed'
            ? h('p', { className: 'mcs-meta mcs-err', style: { fontSize: 13 } }, `升级失败：${job.error ?? '未知错误'}`)
            : job.state === 'interrupted'
              ? h('p', { className: 'mcs-meta mcs-warn', style: { fontSize: 13 } }, '宿主已重启，升级状态未知，请点『检查更新』核对版本。')
              : h('p', { className: 'mcs-meta mcs-busy' }, `正在升级到 ${job.version}…请勿关闭宿主服务。`),
        job.backupRoot ? h('p', { className: 'mcs-meta' }, `旧版本保留在 ${job.backupRoot}，可回滚。`) : null,
        (job.steps ?? []).length > 0
          ? h('ul', { className: 'mcs-steps' }, job.steps.map((row, i) =>
              h('li', { key: i },
                h('span', { className: row.state === 'fail' ? 'mcs-err' : row.state === 'ok' ? 'mcs-ok' : '' }, `${stepIcon(row.state)} ${row.text}`),
                row.state === 'fail' && row.detail ? h('div', { className: 'mcs-step-detail' }, row.detail) : null,
              ),
            ))
          : null,
        job.state === 'succeeded'
          ? h('div', { className: 'mcs-row' },
              h('button', { className: 'mcs-btn mcs-btn-primary', onClick: () => location.reload() }, '刷新页面'),
              h('button', { className: 'mcs-btn', onClick: () => void loadStatus(true) }, '重新读取状态'),
            )
          : null,
      );

      if (unsupported) {
        // MaintenanceCards 已经按 env.dshUpdate 决定画不画这张卡，走到这里说明能力探测
        // 结果与渲染不一致（宿主中途换了形态），保险起见直接不画。
        return null;
      }
      // 首次探测完成前不画占位卡：非 Web 宿主上它永远不会出现。
      if (status === null && busy === 'check' && error === '') return null;
      return h(
        Card,
        {
          title: 'DSH 更新',
          aside: status === null || status.ok === false ? null : h(
            'span',
            { className: 'mcs-pill' },
            (!status.current || !status.current.version || status.registryError) ? '检查失败，未确认' : status.updateAvailable ? `有新版 ${latest}` : `已是最新 ${status.current.version}`,
          ),
        },
        h('p', { className: 'mcs-meta' },
          '检查 DSH 本体（@deepseek-ai/dsh）的新版本。升级会装一棵新树、校验通过后替换当前安装并重启宿主；旧树保留可回滚。有插件不兼容时会先警告，需显式确认。'),
        status === null
          ? (error !== ''
              ? h('div', null,
                  h('p', { className: 'mcs-meta mcs-err' }, error),
                  h('button', { className: 'mcs-btn', disabled: busy !== '', onClick: () => void loadStatus(true) }, '重试'))
              : h('p', { className: 'mcs-meta' }, busy === 'check' ? '正在查询 npm registry…' : '读取中…'))
          : status.supported === false
            ? h('p', { className: 'mcs-meta mcs-warn' }, '这个宿主没有可换的 npm 安装树（例如桌面端或只读镜像），请用宿主自带的更新方式。')
            : h(
              'div',
              null,
              h('p', { className: 'mcs-meta mcs-ver' },
                `当前 ${status.current?.version ?? '未知'}${status.updateAvailable ? ` → 最新 ${latest}` : ''}${publishedAt ? `（发布于 ${String(publishedAt).slice(0, 10)}）` : ''}`),
              status.registryError ? h('p', { className: 'mcs-meta mcs-err' }, `查询 registry 失败：${status.registryError}`) : null,
              status.updateAvailable && status.notes
                ? h('details', { className: 'mcs-details', open: true },
                    h('summary', null, '更新内容（发布说明）'),
                    h('pre', { className: 'mcs-pre mcs-notes' }, status.notes))
                : null,
              status.updateAvailable && status.compat
                ? (blockers.length > 0
                    ? h('div', { className: 'mcs-meta mcs-err' },
                        h('p', { style: { margin: '6px 0 2px' } }, `⚠ ${blockers.length} 个插件与 ${latest} 不兼容，升级后会被宿主跳过（功能失效）：`),
                        h('ul', { style: { margin: '2px 0', paddingLeft: 18 } }, blockers.map((b, i) =>
                          h('li', { key: i }, `${b.name} ${b.installed}（${b.failed?.length ?? 0} 项版本范围不满足${b.failed?.[0]?.peer ? `，如 ${b.failed[0].peer} ${b.failed[0].range ?? ''}` : ''}）`))),
                        h('p', { style: { margin: '2px 0' } }, `建议等这些插件发布兼容版本后再升级。${skippedNote}`))
                    : status.compat.error
                      ? h('p', { className: 'mcs-meta mcs-warn' }, `兼容预检不可用：${status.compat.error}${skippedNote}`)
                      : h('p', { className: 'mcs-meta mcs-ok' },
                          compatSkipped.length > 0
                            ? `兼容预检：检查 ${status.compat.checked} 个插件，未发现不兼容（${compatSkipped.length} 项无法判定已跳过）`
                            : `兼容预检：检查 ${status.compat.checked} 个插件，全部兼容`))
                : null,
              error !== '' ? h('p', { className: 'mcs-meta mcs-err' }, error) : null,
              confirm === 1
                ? h('div', { className: 'mcs-meta mcs-warn' },
                    h('p', null, `确认升级到 ${latest}？将替换安装树并自动重启宿主（短暂停机约 20 秒），旧树保留可回滚。`),
                    h('div', { className: 'mcs-row' },
                      h('button', { className: 'mcs-btn mcs-btn-primary', disabled: busy !== '', onClick: () => void start(false) }, '确认升级'),
                      h('button', { className: 'mcs-btn', onClick: () => { setConfirm(0); setError(''); setServerBlockersSet(false); setServerBlockers([]); } }, '取消')))
                : null,
              confirm === 2
                ? h('div', { className: 'mcs-meta mcs-err' },
                    h('p', null, blockers.length > 0
                      ? `仍要升级到 ${latest}？不兼容的插件会被跳过：${blockers.map((b) => b.name).join('、')}。它们的功能将失效，直到发布兼容版本。${compatSkipped.length > 0 ? `另有 ${compatSkipped.length} 项无法判定：${compatSkipped.join('、')}。` : ''}`
                      : compatSkipped.length > 0
                        ? `有 ${compatSkipped.length} 项插件/依赖版本无法判定：${compatSkipped.join('、')}。继续升级可能使它们失效，是否继续？`
                        : '存在未确认的升级风险（兼容预检不可用或插件不兼容），强制继续可能使部分插件失效。'),
                    h('div', { className: 'mcs-row' },
                      h('button', { className: 'mcs-btn mcs-btn-primary', disabled: busy !== '', onClick: () => void start(true) }, '仍要升级（跳过不兼容插件）'),
                      h('button', { className: 'mcs-btn', onClick: () => { setConfirm(0); setError(''); setServerBlockersSet(false); setServerBlockers([]); } }, '取消')))
                : null,
              h('div', { className: 'mcs-row' },
                status.updateAvailable && confirm === 0
                  ? h('button', {
                      className: 'mcs-btn mcs-btn-primary',
                      disabled: busy !== '' || running,
                      onClick: () => setConfirm(blockers.length > 0 || status.compat?.error || compatSkipped.length > 0 ? 2 : 1),
                    }, busy === 'start' ? '启动中…' : `升级到 ${latest}`)
                  : null,
                h('button', { className: 'mcs-btn', disabled: busy !== '' || running || confirm !== 0, onClick: () => void loadStatus(true) },
                  busy === 'check' ? '检查中…' : '检查更新'),
              ),
            ),
        jobView,
      );
    }

    function RestartCard() {
      const [info, setInfo] = React.useState(null);
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState('');
      const [confirming, setConfirming] = React.useState(false);
      const [phase, setPhase] = React.useState('idle');
      const timer = React.useRef(null);

      const load = React.useCallback(async () => {
        setBusy(true);
        setError('');
        try {
          const value = await call('/restart');
          if (value.ok !== true) setError(value.error ?? '读取重启状态失败');
          else setInfo(value);
        } catch (err) {
          setError(String(err?.message ?? err));
        } finally {
          setBusy(false);
        }
      }, []);

      React.useEffect(() => {
        void load();
        return () => {
          if (timer.current !== null) clearInterval(timer.current);
        };
      }, [load]);

      // 排程之后每 2 秒探一次：宿主回来时页面会自动重载，没回来就一直转。
      const watch = () => {
        if (timer.current !== null) clearInterval(timer.current);
        timer.current = setInterval(async () => {
          try {
            const value = await call('/status');
            if (value.ok === true) {
              clearInterval(timer.current);
              timer.current = null;
              setPhase('back');
              setTimeout(() => window.location.reload(), 1200);
            }
          } catch {
            /* 宿主正在停机，连接失败是正常的 */
          }
        }, 2000);
      };

      const schedule = async () => {
        setConfirming(false);
        setBusy(true);
        setError('');
        try {
          const value = await call('/restart/schedule', { method: 'POST', body: { delaySeconds: 3 } });
          if (value.ok !== true) setError(value.error ?? '排程失败');
          else {
            setPhase('scheduled');
            watch();
          }
        } catch (err) {
          setError(String(err?.message ?? err));
        } finally {
          setBusy(false);
        }
      };

      const cancel = async () => {
        setBusy(true);
        try {
          const value = await call('/restart/cancel', { method: 'POST', body: {} });
          if (value.ok === true) {
            setPhase('idle');
            if (timer.current !== null) clearInterval(timer.current);
            timer.current = null;
            await load();
          } else setError(value.error ?? '撤销失败');
        } catch (err) {
          setError(String(err?.message ?? err));
        } finally {
          setBusy(false);
        }
      };

      const pending = info?.pending ?? null;
      const scheduling = phase === 'scheduled' || phase === 'restarting' || pending?.state === 'running';
      return h(
        Card,
        {
          title: '宿主重启',
          aside: h('span', { className: 'mcs-pill' }, 'self_restart'),
        },
        h(
          'p',
          { className: 'mcs-meta' },
          '装/升级插件、改了宿主代码之后需要重启。点这里跟 agent 用 self_restart 是同一条路径：先排程，约 3 秒后由独立 helper 停进程，systemd 拉回来，页面自动重连。',
        ),
        info === null
          ? h('p', { className: 'mcs-meta' }, busy ? '读取中…' : '暂无状态')
          : h(
              'div',
              { className: 'mcs-meta' },
              h('div', null, `当前进程 pid ${info.self?.pid ?? '?'}，已运行 ${compact(info.self?.uptimeSeconds)}`),
              h('div', { className: 'mcs-code' }, info.self?.execPath ?? ''),
              info.plan
                ? h('div', null, `重启会结束 ${info.plan.killList?.length ?? 0} 个进程，用 systemd 拉回来`)
                : info.planError
                  ? h('div', { className: 'mcs-warn' }, `体检失败：${info.planError}`)
                  : null,
              info.last
                ? h('div', null, `上一次：${info.last.result ?? info.last.state ?? '未知'} · ${info.last.finishedAt ?? info.last.requestedAt ?? ''}`)
                : h('div', null, '还没有重启记录'),
            ),
        pending !== null && pending.state === 'running'
          ? h('p', { className: 'mcs-meta mcs-warn' }, `排程 ${pending.id} 待执行（延迟 ${pending.delaySeconds ?? '?'} 秒）`)
          : null,
        phase === 'scheduled'
          ? h('p', { className: 'mcs-meta mcs-ok' }, '已排程，约 3 秒后重启；页面会自动重新连上。')
          : null,
        phase === 'back'
          ? h('p', { className: 'mcs-meta mcs-ok' }, '宿主已回来，正在刷新页面…')
          : null,
        h(
          'div',
          { className: 'mcs-row' },
          h(
            'button',
            {
              className: `mcs-btn ${confirming ? 'mcs-btn-danger' : 'mcs-btn-primary'}`,
              disabled: busy || scheduling,
              onClick: () => {
                if (confirming) void schedule();
                else {
                  setConfirming(true);
                  setTimeout(() => setConfirming(false), 4000);
                }
              },
            },
            scheduling ? '重启中…' : confirming ? '确认重启？再点一次' : '重启宿主',
          ),
          pending !== null && pending.state === 'running'
            ? h('button', { className: 'mcs-btn', disabled: busy, onClick: () => void cancel() }, '撤销排程')
            : null,
          h('button', { className: 'mcs-btn', disabled: busy, onClick: () => void load() }, busy ? '读取中…' : '刷新状态'),
        ),
        error !== '' ? h('p', { className: 'mcs-meta mcs-err' }, error) : null,
      );
    }

    /** 宿主能力探测结果，给几张卡共用，避免每张卡各打一次 /platform。 */
    const ClientEnv = React.createContext(undefined);

    /**
     * 维护面板：顶部固定标题与 tab，下方内容区独立滚动 —— 宿主 main 槽位
     * 是 overflow: hidden 的 flex 容器，面板必须自己撑满高度并交出滚动条。
     * 更新 / 重启按宿主能力按需出现，模型与默认模型归在一个 tab 里。
     */
    function Panel() {
      const [env, setEnv] = React.useState(undefined);
      const [catalogVersion, setCatalogVersion] = React.useState(0);
      const [tab, setTab] = React.useState('models');
      React.useEffect(() => {
        let alive = true;
        call('/platform')
          .then((value) => { if (alive) setEnv(value?.ok === true ? value : false); })
          .catch(() => { if (alive) setEnv(false); });
        return () => { alive = false; };
      }, []);
      const restartOn = env !== undefined && env !== false && env.restartRoute === true;
      const updateOn = env !== undefined && env !== false && env.dshUpdate === true;
      const tabs = [{ id: 'models', label: '模型与默认模型' }];
      if (updateOn) tabs.push({ id: 'update', label: 'DSH 更新' });
      if (restartOn) tabs.push({ id: 'restart', label: '宿主重启' });
      const active = tabs.some((t) => t.id === tab) ? tab : 'models';
      const desktopOnly = env !== undefined && env !== false && (env.desktop === true || env.platform === 'win32');
      const head = desktopOnly
        ? 'Windows/桌面端：DSH 更新由宿主自带更新器负责，重启直接退出程序再重新进入；这里只保留模型目录与默认模型维护。'
        : env !== undefined && env !== false && env.dshUpdate === false && !restartOn
          ? '这里只保留模型目录与默认模型维护；DSH 更新与宿主重启走宿主自带的方式。'
          : 'DSH 本体更新、宿主重启、模型目录与默认模型维护。点一下就好，不用再找 agent 代劳。';
      const body = active === 'models'
        ? h(
            React.Fragment,
            null,
            h(CatalogCard, { onSynced: () => setCatalogVersion((n) => n + 1) }),
            h(DefaultModelCard, { version: catalogVersion }),
          )
        : active === 'update'
          ? h(UpdateCard, null)
          : h(RestartCard, null);
      return h(
        'div',
        { className: 'mcs-root' },
        h('style', null, css),
        h(
          'div',
          { className: 'mcs-top' },
          h(
            'div',
            { className: 'mcs-inner' },
            h(
              'div',
              { className: 'mcs-head' },
              h('h1', { className: 'mcs-title' }, '维护'),
              h('span', { className: 'mcs-pill' }, 'dsh-maintenance'),
            ),
            h('p', { className: 'mcs-sub' }, head),
            h(
              'div',
              { className: 'mcs-tabs', role: 'tablist' },
              tabs.map((t) =>
                h(
                  'button',
                  {
                    key: t.id,
                    type: 'button',
                    role: 'tab',
                    'aria-selected': active === t.id,
                    className: `mcs-tab${active === t.id ? ' mcs-tab-active' : ''}`,
                    onClick: () => setTab(t.id),
                  },
                  t.label,
                ),
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'mcs-body' },
          h(
            'div',
            { className: 'mcs-inner' },
            h(ClientEnv.Provider, { value: env }, body),
          ),
        ),
      );
    }

    return {
      name: 'qwen-catalog-sync',
      inject: ['slots'],
      apply(ctx) {
        const offMain = ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: PANEL_ID }, Panel),
        );
        const offNav = ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            { name: 'sidebar.panellist', id: PANEL_ID, order: 20, label: () => '维护' },
            // 侧栏图标要给槽位一个稳定的 id，否则插件管理页里会出现「未知插件」占位。
            MaintenanceIcon,
          ),
        );
        // 卸载时把两条 slot 注册撤掉；老宿主没有 ctx.effect 就交给自动回收。
        if (typeof ctx.effect === 'function') {
          ctx.effect(() => () => {
            if (typeof offNav === 'function') offNav();
            if (typeof offMain === 'function') offMain();
          });
        }
      },
    };
  },
});
