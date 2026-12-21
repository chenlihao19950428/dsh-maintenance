/**
 * dsh-qwen-catalog-sync — 「DSH 更新」卡的宿主半身
 *
 * 检查 @deepseek-ai/dsh 的新版本、拉发布说明、预检 profile 里插件的兼容范围，
 * 确认后执行升级流水线：
 *   装新树到 <root>-next → 批准 install scripts + rebuild → --version /
 *   --dump-config 双校验 → 按新树实测版本精确复检兼容 → 换树（旧树保留为
 *   <旧版本>.bak-<旧版本>）→ 经 restart-planner（可选）安排重启。
 *
 * **平台边界（重要）**：这条流水线只服务于「自己管理安装树」的宿主，具体是
 * Linux/macOS 上 npm 安装、由 systemd 等进程管理器拉起的服务端宿主（本机
 * DSH Web）。以下情况整张卡与全部 /update/* 路由都不挂载、不出现在界面上：
 *   - 桌面端（Windows/macOS 打包版，进程本身是 Electron，或 profile 是
 *     desktop）——它有自己的内置更新器，插件不该去动它的 app.asar；
 *   - 非 Linux/macOS 平台（win32 的安装树是 .cmd 启动器，没有 lib/bin.js，
 *     rename 换树也会被占用文件挡住）；
 *   - 宿主自报安装锚点（DSH_INSTALL_DIR）不在本机文件系统
 *     上（例如源码检出、只读镜像、容器里的 dist）。
 * 因此用户在别的机器上装这一个插件即可，不需要再装 restart-planner 之类的
 * 外部插件：升级后的重启由这里自己安排（懒加载 restart-planner，没装就降级成
 * 手动重启提示，绝不让整张卡报错）。
 *
 * 安全边界：
 * - 全部路由走与模型目录卡相同的宿主准入（0.3 起托管给 webServer 默认鉴权）。
 * - 有插件不兼容时必须显式 confirmBlockers 才肯换树；换树前还有一道按新树
 *   实际卫星包版本的精确复检，预估漏掉的这里兜住。
 * - 任一前置步骤失败都不动当前安装树；暂存目录保留供排查。
 * - 同一时刻只允许一个升级任务。
 *
 * @module dsh-qwen-catalog-sync/self-update
 */

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, renameSync, rmSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { PREFIX, profileDirOf, restartPlanner, plannerOptions, sendJson, readJsonBody, UI_RESTART } from './shared.js';

const PKG = '@deepseek-ai/dsh';
const GH_REPO = 'deepseek-ai/deepseek-harness';
const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
/** 只有这些平台按「npm 安装、能就地换树」处理；win32 直接不挂载。 */
const NPM_PLATFORMS = new Set(['linux', 'darwin']);

/** 当前升级任务（进程内存态；重启后自然清空，面板以版本号变化判断完成）。 */
let job = null;
/** registry 查询缓存：60 秒内不重复打 npm view。 */
let regCache = null;
let semverCache;

/* ---------------------------------------------------------------- 运行环境判定 */

function isInside(path, root) {
  if (!root) return false;
  const key = root.replace(/[\\/]+$/, '');
  if (key === '') return false;
  return path === key || path.startsWith(`${key}/`) || path.startsWith(`${key}\\`);
}

/**
 * 判断当前宿主是不是「服务端 npm 托管」形态 —— 只有它才应该显示 DSH 更新卡。
 * 返回 { ok, reason, platform, desktop, argv1, installDir }，reason 是给日志/面板
 * 用的中文原因，ok=false 时调用方应当完全不注册路由。
 *
 * 判定顺序（任一命中就不挂载）：
 *   1. 进程是 Electron（桌面版：进程跑在 electron 二进制里，asar 里的树既
 *      不该被插件改写，也确实没有可执行的 lib/bin.js）；
 *   2. profile 是 desktop（DSH_PROFILE=desktop；桌面端开发模式）；
 *   3. 平台不在 linux/darwin；
 *   4. 宿主自报的安装锚点与 argv[1] 实际运行树不一致 —— 说明运行的不是本机这份
 *      npm 安装（源码 / 只读镜像）；
 *   5. 最终 locatable 的安装树不存在。
 * 默认放行（形态判定失败不误伤 Linux 服务端），失败原因写进日志。
 */
export function hostEnv() {
  const platform = process.platform;
  const profile = process.env.DSH_PROFILE ?? '';
  const desktop = Boolean(process.versions.electron) || profile === 'desktop';
  const argv1 = process.argv[1] ?? null;
  // 只认 DSH_INSTALL_DIR 作为「宿主自报安装锚点」。DSH_INSTALL_DIR 本来就是 DSH 自己
  // 给 bash 工具注入的变量（shell-env：= dirname(profile.installAnchor)），
  // 也就是运行中那份 @deepseek-ai/dsh 的 package.json 目录（本机为
  // /opt/dsh/node_modules/@deepseek-ai/dsh），不是安装根，所以下面的比对必须按
  // 「锚点是否落在 argv 树里」判断。不再读 DSH_INSTALL_ROOT/DSH_ROOT：
  // 那两个变量是别的部署习惯，语义不一定一致，误判会整卡消失。
  const installAnchor = process.env.DSH_INSTALL_DIR ?? null;
  const base = { platform, desktop, argv1, installAnchor, profile };
  if (desktop) return { ...base, ok: false, reason: '当前是桌面端宿主，DSH 更新由桌面端自己负责' };
  if (!NPM_PLATFORMS.has(platform)) {
    return { ...base, ok: false, reason: `当前平台 ${platform} 的安装树不是可换树的 npm 目录（Windows 桌面端由其自身更新器处理）` };
  }
  // 宿主明确告诉我们在别的目录跑（源码检出 / 只读镜像），本机这份 tree 改了也没意义。
  if (installAnchor && argv1) {
    let realArgv = argv1; let realAnchor = installAnchor;
    try { realArgv = realpathSync(argv1); } catch { /* 用原值比对 */ }
    try { realAnchor = realpathSync(installAnchor); } catch { /* 包根可能还没解包，退回它的父目录再比 */ }
    if (!existsSync(realAnchor)) realAnchor = dirname(resolve(installAnchor));
    const argvRoot = treeRootOf(realArgv);
    // 锚点可能是包目录（…/node_modules/@deepseek-ai/dsh）、其父的 node_modules，或
    // 源码检出的 apps/cli —— 只要落在 argv 树内就算同一份安装。
    if (argvRoot !== null && !isInside(realAnchor, argvRoot) && !isInside(argvRoot, realAnchor)) {
      return { ...base, ok: false, reason: `运行中的 DSH 不是本机 npm 安装树（argv=${realArgv}，安装锚点=${realAnchor}）` };
    }
  }
  return { ...base, ok: true, reason: 'npm 托管的服务端宿主，可在此面板更新' };
}

/** 从 argv[1] 上溯到包含 node_modules/@deepseek-ai/dsh 的那棵树。 */
function treeRootOf(absolutePath) {
  let dir = dirname(absolutePath);
  for (let i = 0; i < 8; i += 1) {
    if (basename(dir) === 'node_modules') return dirname(dir);
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/* ---------------------------------------------------------------- 基础探测 */

/**
 * 运行中宿主的安装目录与版本：argv[1] 实际运行树优先 → env 提示。
 * 不再自带 `/opt/dsh` 之类的平台专属兜底：那是 Linux 部署约定，在别的机器
 * 上不存在，硬编码只会让「找不到安装」变成「找错安装」。候选按 realpath
 * 比对去重（符号链接安全）。
 */
export function installInfo() {
  const candidates = [];
  const argv1 = process.argv[1];
  if (argv1) {
    let argvReal;
    try { argvReal = realpathSync(argv1); } catch { argvReal = resolve(argv1); }
    const root = treeRootOf(argvReal);
    if (root !== null) candidates.push(root);
  }
  const hinted = process.env.DSH_INSTALL_DIR ?? null;
  if (hinted) candidates.push(hinted);
  const seen = new Set();
  for (const root of candidates) {
    let key;
    try { key = realpathSync(root); } catch { key = resolve(root); }
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const p = JSON.parse(readFileSync(join(root, 'node_modules', PKG, 'package.json'), 'utf8'));
      if (p.name !== PKG || typeof p.version !== 'string') continue;
      const bin = join(root, 'node_modules', PKG, 'lib', 'bin.js');
      if (!existsSync(bin)) continue;
      return { root, version: p.version, bin };
    } catch { /* 下一个候选 */ }
  }
  return null;
}

/** 这台机器上的 npm 可执行文件（Windows 是 npm.cmd，必须显式带上扩展名）。 */
function npmCommand() {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm';
}

/** semver：先从 profile 的 node_modules 找，再从宿主安装树找；都没有返回 null。 */
function semverOf(ctx) {
  if (semverCache !== undefined) return semverCache;
  const roots = [profileDirOf(ctx)];
  const info = installInfo();
  if (info) roots.push(info.root);
  for (const root of roots) {
    try {
      const require = createRequire(join(root, 'package.json'));
      semverCache = require('semver');
      return semverCache;
    } catch { /* 下一个 */ }
  }
  semverCache = null;
  return null;
}

/**
 * 子进程跑命令，收 stdout/stderr（各截尾 200KB），超时先 TERM 后 KILL。
 * KILL 后 5s 内 'close' 仍未触发（孙进程持有管道时 close 永不来）则强制
 * resolve 超时错误并解绑监听、清理定时器 —— Promise 不得永挂。
 */
function run(cmd, args, { cwd, timeoutMs = 120_000 } = {}) {
  return new Promise((resolvePromise, reject) => {
    // Windows 上 npm 是 npm.cmd，必须 shell 才能启动；参数都是我们自己的常量，不拼接用户输入。
    const shell = cmd.endsWith('.cmd');
    const child = spawn(cmd, args, { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], shell, windowsHide: true });
    let out = ''; let err = ''; let settled = false;
    const cap = (s) => (s.length > 200_000 ? s.slice(-200_000) : s);
    let killTimer = null; let forceTimer = null;
    const cleanup = () => {
      clearTimeout(timer);
      if (killTimer !== null) clearTimeout(killTimer);
      if (forceTimer !== null) clearTimeout(forceTimer);
      child.stdout.removeAllListeners('data');
      child.stderr.removeAllListeners('data');
      child.removeAllListeners('close');
      child.removeAllListeners('error');
      child.stdout.destroy();
      child.stderr.destroy();
    };
    const timer = setTimeout(() => {
      try { child.kill('SIGTERM'); } catch { /* 已退出 */ }
      killTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* 已退出 */ }
        forceTimer = setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          resolvePromise({
            code: null,
            timedOut: true,
            stdout: out,
            stderr: cap(`${err}\n[run] 超时兜底：已 SIGKILL 直接子进程，但 5s 内未收到 close（可能有孙进程持有管道），强制结束。`),
          });
        }, 5000);
        forceTimer.unref?.();
      }, 5000);
      killTimer.unref?.();
    }, timeoutMs);
    timer.unref?.();
    child.stdout.on('data', (d) => { out = cap(out + d); });
    child.stderr.on('data', (d) => { err = cap(err + d); });
    child.on('error', (e) => { if (!settled) { settled = true; cleanup(); reject(e); } });
    child.on('close', (code) => {
      if (settled) return;
      settled = true; cleanup();
      resolvePromise({ code, stdout: out, stderr: err });
    });
  });
}

function mustOk(result, label) {
  if (result.code !== 0) {
    const tail = (result.stderr || result.stdout || '').trim().slice(-1500);
    throw new Error(`${label} 失败（exit ${result.code}）：${tail}`);
  }
  return result;
}

/** npm view dist-tags + time（60s 缓存，force 绕过）。 */
async function registryInfo(ctx, force = false) {
  if (!force && regCache && Date.now() - regCache.at < 60_000) return regCache.data;
  const result = await run(npmCommand(), ['view', PKG, 'dist-tags', 'time', '--json'], {
    cwd: profileDirOf(ctx), timeoutMs: 60_000,
  });
  mustOk(result, '查询 npm registry');
  const data = JSON.parse(result.stdout);
  regCache = { at: Date.now(), data };
  return data;
}

/** GitHub 发布说明（中文段优先）；拉不到就返回 null，面板降级只显示版本差。 */
async function releaseNotes(version) {
  try {
    const res = await fetch(`https://api.github.com/repos/${GH_REPO}/releases/tags/dsh-v${version}`, {
      headers: { 'user-agent': 'dsh-qwen-catalog-sync', accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const body = (await res.json())?.body;
    if (typeof body !== 'string' || body === '') return null;
    let text = body;
    const cn = text.indexOf('id="cn-');
    const en = text.indexOf('id="en-');
    if (cn !== -1) {
      // 从标记所在开标签起切，避免把 `id="cn-…">` 的尾巴留在正文里。
      const start = text.lastIndexOf('<', cn);
      const end = en > cn ? text.lastIndexOf('<', en) : text.length;
      text = text.slice(start === -1 ? cn : start, end === -1 ? text.length : end);
    } else if (en !== -1) {
      const start = text.lastIndexOf('<', en);
      text = text.slice(start === -1 ? en : start);
    }
    text = text
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\r/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return text.slice(0, 6000);
  } catch {
    return null;
  }
}

/**
 * 插件兼容预检：profile 每个依赖的 peerDependencies 与 engines.dsh 对目标版本
 * 做 semver 判定。只有 `@deepseek-ai/dsh-*` 卫星包与 engines.dsh 跟随核心版本线；
 * cordis / schemastery 等独立库优先按 profile 自己的 node_modules 实际版本判
 * （Node 运行时解析优先用它），缺失再退 preciseRoot（新树）?? 当前安装树。
 * 读不到 package.json 的依赖记入 skipped（不静默跳过）；range 解析抛错记为
 * blocker（failed 条目带 note:'range 无法解析'），不默认放行。结果按插件分组。
 */
export function compatScan(ctx, target, preciseRoot) {
  const semver = semverOf(ctx);
  if (!semver) return { blockers: [], checked: 0, skipped: [], error: 'semver 不可用，无法预检' };
  const dir = profileDirOf(ctx);
  const info = installInfo();
  const versionIn = (root, key) => {
    if (!root) return null;
    try { return JSON.parse(readFileSync(join(root, 'node_modules', key, 'package.json'), 'utf8')).version; } catch { return null; }
  };
  let deps = {};
  try { deps = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).dependencies ?? {}; } catch (error) {
    return { blockers: [], checked: 0, skipped: [], error: `无法读取 profile/package.json：${error instanceof Error ? error.message : String(error)}` };
  }
  const blockers = [];
  const skipped = [];
  let checked = 0;
  for (const name of Object.keys(deps)) {
    let p;
    try { p = JSON.parse(readFileSync(join(dir, 'node_modules', name, 'package.json'), 'utf8')); } catch { skipped.push(name); continue; }
    const ranges = Object.entries(p.peerDependencies ?? {}).filter(([k]) => k.startsWith('@deepseek-ai/'));
    if (typeof p.engines?.dsh === 'string') ranges.push(['engines.dsh', p.engines.dsh]);
    if (ranges.length === 0) continue;
    checked += 1;
    const failed = [];
    for (const [key, range] of ranges) {
      let against;
      if (key === 'engines.dsh' || key === PKG || key.startsWith('@deepseek-ai/dsh-')) {
        against = (preciseRoot ? versionIn(preciseRoot, key) : null) ?? target;
      } else {
        against = versionIn(dir, key) ?? versionIn(preciseRoot ?? info?.root, key);
        if (against === null) { skipped.push(`${name} 的 ${key}`); continue; } // 独立库版本未知，不能静默放行
      }
      let ok;
      try { ok = semver.satisfies(against, range, { includePrerelease: true }); } catch {
        failed.push({ peer: key, range, against, note: 'range 无法解析' });
        continue;
      }
      if (!ok) failed.push({ peer: key, range, against });
    }
    if (failed.length > 0) blockers.push({ name, installed: p.version, failed });
  }
  return { blockers, checked, skipped };
}

/** 预检结论文案：skipped 必须明示，有无法读取的依赖时不得虚报「全部兼容」。 */
function compatSummary(scan, confirmed) {
  const skipped = scan.skipped ?? [];
  const tail = skipped.length > 0 ? `；${skipped.length} 项无法判定已跳过：${skipped.join('、')}` : '';
  if (scan.blockers.length > 0) {
    const names = scan.blockers.map((b) => b.name).join('、');
    return `${confirmed ? '已确认跳过' : '存在'} ${scan.blockers.length} 个不兼容插件：${names}${tail}`;
  }
  if (skipped.length > 0) return `检查 ${scan.checked} 个插件，未发现不兼容${tail}`;
  return `检查 ${scan.checked} 个插件，全部兼容`;
}

/* ---------------------------------------------------------------- 升级流水线 */

async function runUpgrade(ctx, port, target, opts, claimed) {
  // 复用路由守卫通过后同步占位的 job 对象（TOCTOU 防护），不新建。
  job = claimed;
  job.version = target;
  job.startedAt = new Date().toISOString();
  job.finishedAt = null;
  const step = async (text, fn) => {
    const row = { at: new Date().toISOString(), text, state: 'run', detail: null };
    job.steps.push(row);
    try {
      const detail = await fn();
      row.state = 'ok';
      if (detail !== undefined && detail !== null) row.detail = String(detail).slice(-4000);
      return detail;
    } catch (error) {
      row.state = 'fail';
      row.detail = String(error instanceof Error ? error.message : error).slice(-4000);
      throw error;
    }
  };
  try {
    let info;
    await step('定位当前安装', () => {
      info = installInfo();
      if (!info) throw new Error('无法定位 DSH 安装目录（argv/env 里都找不到可运行的 @deepseek-ai/dsh）');
      return `v${info.version} @ ${info.root}`;
    });
    const nextRoot = `${info.root}-next`;
    if (resolve(nextRoot) === resolve(info.root) || dirname(nextRoot) !== dirname(info.root)) {
      throw new Error(`暂存目录不安全：${nextRoot}`);
    }

    await step('校验目标版本存在', async () => {
      const r = await run(npmCommand(), ['view', `${PKG}@${target}`, 'version'], { cwd: profileDirOf(ctx), timeoutMs: 60_000 });
      mustOk(r, '查询目标版本');
      const got = r.stdout.trim().split('\n').pop().trim();
      if (got !== target) throw new Error(`registry 返回 ${got}，与目标 ${target} 不符`);
      return got;
    });

    await step('兼容预检（估算）', () => {
      const scan = compatScan(ctx, target);
      if (scan.error) {
        if (!opts.confirmBlockers) throw new Error(`兼容预检不可用：${scan.error}`);
        return `兼容预检不可用（${scan.error}），已强制确认继续`;
      }
      if (scan.blockers.length > 0 && !opts.confirmBlockers) {
        throw new Error(`不兼容插件：${scan.blockers.map((b) => b.name).join('、')}`);
      }
      return compatSummary(scan, opts.confirmBlockers);
    });

    await step('准备暂存目录', () => {
      rmSync(nextRoot, { recursive: true, force: true });
      mkdirSync(nextRoot, { recursive: true });
      return nextRoot;
    });

    await step(`安装 ${PKG}@${target}（可能几分钟）`, async () => {
      const r = await run(npmCommand(), ['install', '--prefix', nextRoot, `${PKG}@${target}`], { timeoutMs: 15 * 60_000 });
      mustOk(r, 'npm install');
      return r.stdout.trim().slice(-600);
    });

    await step('批准 install scripts 并重建原生依赖', async () => {
      const ls = mustOk(await run(npmCommand(), ['install-scripts', 'ls', '--json'], { cwd: nextRoot, timeoutMs: 60_000 }), '列出 install scripts');
      let parsed;
      try { parsed = JSON.parse(ls.stdout); } catch {
        throw new Error(`install-scripts ls --json 无法解析：${ls.stdout.trim().slice(-600)}`);
      }
      if (!Array.isArray(parsed?.allowScripts)) {
        throw new Error(`install-scripts ls --json 缺少 allowScripts 数组（格式漂移，不能静默跳过批准/重建）：${ls.stdout.trim().slice(-600)}`);
      }
      const entries = parsed.allowScripts;
      const names = [...new Set(entries
        .filter((e) => Array.isArray(e?.changes) && e.changes.some((c) => c?.change === 'pending'))
        .map((e) => e.name)
        .filter((name) => typeof name === 'string' && name !== ''))];
      if (names.length > 0) {
        mustOk(await run(npmCommand(), ['install-scripts', 'approve', ...names], { cwd: nextRoot, timeoutMs: 60_000 }), '批准 install scripts');
        mustOk(await run(npmCommand(), ['rebuild'], { cwd: nextRoot, timeoutMs: 10 * 60_000 }), 'npm rebuild');
      }
      return `pending install scripts ${names.length} 个${names.length > 0 ? `：${names.join('、')}` : ''}`;
    });

    const profileName = basename(profileDirOf(ctx));
    await step('校验新树（--version / --dump-config）', async () => {
      const bin = join(nextRoot, 'node_modules', PKG, 'lib', 'bin.js');
      const v = await run(process.execPath, [bin, '--version'], { timeoutMs: 60_000 });
      mustOk(v, '--version');
      if (v.stdout.trim() !== target) throw new Error(`新树版本 ${v.stdout.trim()} ≠ ${target}`);
      mustOk(await run(process.execPath, [bin, '--profile', profileName, '--dump-config'], { timeoutMs: 120_000 }), '--dump-config');
      return `v${target}，profile ${profileName} 配置可加载`;
    });

    await step('按新树实际版本精确复检兼容', () => {
      const scan = compatScan(ctx, target, nextRoot);
      if (scan.error) {
        if (!opts.confirmBlockers) throw new Error(`兼容预检不可用：${scan.error}`);
        return `兼容预检不可用（${scan.error}），已强制确认继续`;
      }
      if (scan.blockers.length > 0 && !opts.confirmBlockers) {
        throw new Error(`新树实测不兼容（未换树）：${scan.blockers.map((b) => `${b.name} 要求 ${b.failed.map((f) => `${f.peer} ${f.range}`).join('；')}`).join('；')}`);
      }
      return compatSummary(scan, opts.confirmBlockers);
    });

    await step('换树（旧树保留可回滚）', () => {
      let bak = `${info.root}.bak-${info.version}`;
      if (existsSync(bak)) bak += `-${Date.now()}`;
      renameSync(info.root, bak);
      job.backupRoot = bak; // 第二步失败时也留下备份位置，便于人工回滚
      try {
        renameSync(nextRoot, info.root);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        let restored = true; let restoreMsg = '';
        try { renameSync(bak, info.root); job.backupRoot = null; } catch (re) { restored = false; restoreMsg = re instanceof Error ? re.message : String(re); }
        // job.error 与步骤 detail（都取自本错误消息）必须写明 bak 路径、恢复结果、安装位状态。
        throw new Error(
          `换树第二步失败（${nextRoot} → ${info.root}）：${msg}。` +
          `旧树备份 bak=${bak}；恢复旧树${restored ? '成功' : `失败（${restoreMsg}）`}；` +
          (restored
            ? `当前安装位 ${info.root} 已恢复为旧树，新树留在 ${nextRoot} 供排查`
            : `当前安装位 ${info.root} 空缺，旧树在 ${bak}、新树在 ${nextRoot}，需人工回滚：把 ${bak} 移回 ${info.root}`),
        );
      }
      return `旧树 → ${bak}`;
    });

    await step('安排宿主重启', async () => {
      try {
        const { core, plan } = await restartPlanner(ctx);
        const result = await core.scheduleRestart({
          ...plannerOptions(ctx, plan, port),
          schedule: {
            delaySeconds: 10, quietSeconds: 4, maxWaitSeconds: 180,
            reason: `DSH 升级到 ${target}`,
          },
        });
        job.restart = { scheduled: true, id: result.id ?? null };
        return `已排程重启（${result.id ?? 'ok'}），约 10 秒后开始`;
      } catch (error) {
        job.restart = {
          scheduled: false,
          hint: `自动重启不可用（${error instanceof Error ? error.message : error}）。请让 agent 执行 self_restart，或手动重启 dsh-web 服务。`,
        };
        return job.restart.hint;
      }
    });

    job.state = 'succeeded';
    job.finishedAt = new Date().toISOString();
  } catch (error) {
    job.state = 'failed';
    job.error = error instanceof Error ? error.message : String(error);
    job.finishedAt = new Date().toISOString();
  }
}

/* ---------------------------------------------------------------- 路由 */

/**
 * 在 Web 宿主上挂载 DSH 更新路由（与模型目录路由同一准入、同一注册方式）。
 * 只在 hostEnv() 判定为「服务端 npm 托管」时注册；其余平台整组路由不存在，
 * 面板也就不会渲染这张卡。
 *
 * @param {object} ctx 宿主上下文
 * @param {object} scope webServer 注入作用域
 * @param {object} server webServer 服务
 * @param {(method: string, handler: Function) => Function} wrap 准入包装器
 * @param {() => number} port 宿主端口
 * @param {{ok: boolean, reason: string}} [env] 宿主环境判定（默认当场算）
 */
export function mountSelfUpdate(ctx, scope, server, wrap, port, env = hostEnv()) {
  if (!env.ok) {
    const log = ctx?.logger?.('dsh-qwen-catalog-sync') ?? ctx?.logger?.('dsh-qwen-catalog');
    try { log?.('info')?.('DSH 更新卡不挂载：%s', env.reason); } catch { /* 日志不可用不影响启动 */ }
    return;
  }
  const profileName = () => basename(profileDirOf(ctx));
  const routes = [
    {
      kind: 'exact',
      path: `${PREFIX}/update/status`,
      handler: wrap('GET', async (request) => {
        const force = new URL(request.url, 'http://localhost').searchParams.get('force') === '1';
        const info = installInfo();
        let reg = null; let registryError = null;
        try { reg = await registryInfo(ctx, force); } catch (error) { registryError = error instanceof Error ? error.message : String(error); }
        let latest = reg?.['dist-tags']?.latest ?? null;
        if (latest !== null && !VERSION_RE.test(String(latest))) {
          registryError = registryError ?? `registry 返回的 latest 版本不合法：${latest}`;
          latest = null;
        }
        const current = info?.version ?? null;
        const semver = semverOf(ctx);
        // 降级防护：只有 semver.gt 才算有更新；semver 不可用时退回字符串比对。
        const updateAvailable = Boolean(latest && current && (semver ? semver.gt(latest, current) : latest !== current));
        let notes = null;
        let compat = null;
        if (updateAvailable) {
          notes = await releaseNotes(latest);
          compat = compatScan(ctx, latest);
        }
        const time = reg?.time ?? {};
        const recent = Object.entries(time)
          .filter(([k]) => k !== 'created' && k !== 'modified')
          .sort((a, b) => String(b[1]).localeCompare(String(a[1])))
          .slice(0, 8)
          .map(([version, publishedAt]) => ({ version, publishedAt }));
        return {
          ok: true,
          // supported=false 时客户端只显示卡片不显示操作按钮（例如定位不到安装树）。
          supported: info !== null,
          platform: process.platform,
          profile: profileName(),
          current: { version: current, root: info?.root ?? null },
          latest, distTags: reg?.['dist-tags'] ?? null, recent,
          notes, compat, updateAvailable, registryError,
          checkedAt: new Date().toISOString(),
          job: job ? { state: job.state, version: job.version } : null,
        };
      }),
    },
    {
      kind: 'exact',
      path: `${PREFIX}/update/run`,
      handler: wrap('POST', async (request, response) => {
        if (job?.state === 'running') {
          sendJson(response, 409, { ok: false, error: '已有升级任务在进行' });
          return undefined;
        }
        // TOCTOU 防护：守卫通过后立刻同步占位，后续 await 期间的并发请求都会被上面的守卫挡住。
        job = { state: 'running', version: null, steps: [], restart: null, backupRoot: null, error: null };
        try {
          const body = await readJsonBody(request);
          let target = typeof body.version === 'string' && body.version.trim() !== '' ? body.version.trim() : null;
          let registryError = null;
          if (!target) {
            try { target = (await registryInfo(ctx))?.['dist-tags']?.latest ?? null; } catch (error) {
              registryError = error instanceof Error ? error.message : String(error);
            }
          }
          if (!target || !VERSION_RE.test(target)) {
            job = null;
            sendJson(response, 400, {
              ok: false,
              error: registryError !== null ? `无法获取 registry 最新版本：${registryError}` : `目标版本不合法：${target}`,
            });
            return undefined;
          }
          const info = installInfo();
          if (!info) {
            job = null;
            sendJson(response, 500, { ok: false, error: '无法定位 DSH 安装目录' });
            return undefined;
          }
          const semver = semverOf(ctx);
          if (semver && semver.lt(target, info.version)) {
            job = null;
            sendJson(response, 409, { ok: false, error: '目标版本低于当前版本，本面板不做降级；回滚请用备份树' });
            return undefined;
          }
          if (target === info.version) {
            job = null;
            sendJson(response, 409, { ok: false, error: `当前已是 ${target}` });
            return undefined;
          }
          const scan = compatScan(ctx, target);
          // 预检不可用（semver 缺失等）fail-closed：未强制确认一律 409，blockers 空数组＝风险类确认。
          if (scan.error && body.confirmBlockers !== true) {
            job = null;
            sendJson(response, 409, { ok: false, error: `兼容预检不可用：${scan.error}；如仍要继续请强制确认`, blockers: [] });
            return undefined;
          }
          if (scan.blockers.length > 0 && body.confirmBlockers !== true) {
            job = null;
            sendJson(response, 409, { ok: false, error: '存在不兼容插件，升级后它们会被宿主跳过；如仍要升级请显式确认', blockers: scan.blockers });
            return undefined;
          }
          void runUpgrade(ctx, port(), target, { confirmBlockers: body.confirmBlockers === true }, job);
          return { ok: true, started: true, version: target };
        } catch (error) {
          // 占位后任何异常（如 413 请求体过大）都必须释放占位，否则面板永久 409。
          job = null;
          throw error;
        }
      }),
    },
    {
      kind: 'exact',
      path: `${PREFIX}/update/progress`,
      handler: wrap('GET', async () => ({ ok: true, job })),
    },
    {
      kind: 'exact',
      path: `${PREFIX}/update/restart`,
      handler: wrap('POST', async (request, response) => {
        if (job?.state === 'running') {
          sendJson(response, 409, { ok: false, error: '升级进行中，禁止重启' });
          return undefined;
        }
        const body = await readJsonBody(request);
        try {
          const { core, plan } = await restartPlanner(ctx);
          const result = await core.scheduleRestart({
            ...plannerOptions(ctx, plan, port()),
            schedule: {
              ...UI_RESTART,
              reason: typeof body.reason === 'string' && body.reason !== '' ? body.reason : 'DSH 更新面板手动重启',
            },
          });
          return { ok: true, id: result.id ?? null };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : String(error), hint: '请让 agent 执行 self_restart，或手动重启 dsh-web 服务' };
        }
      }),
    },
  ];
  for (const route of routes) {
    if (typeof scope.effect === 'function') scope.effect(() => server.register(route));
    else server.register(route);
  }
}
