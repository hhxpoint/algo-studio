// 冒烟测试：构建产物必须能真正启动、渲染出画面、点开文件、且渲染进程无 console.error。
// 用法：npm run smoke
//   ALGO_SMOKE_ONLY=close:hang     只跑指定的一轮（逗号分隔可以指定多轮）
//   ALGO_SMOKE_CLOSE=0             跳过关闭守卫那几轮（调试别的功能时省时间）
//
// 一共七轮，每轮都是一次独立的进程启动：
//   main            完整流程：打开文件、导航拦截、外观、语言服务、命令面板、题库、运行、同步面板、输入法
//   close:guards    关窗守卫 + 窗口里面的三条路（关单个标签、关全部标签、切换目录）+「重启并安装」
//   close:discard   有未保存的修改，用户点「不保存」
//   close:clean     没有未保存的修改：不该弹任何对话框
//   close:save-failed  保存失败（文件被设成只读）
//   close:hang      渲染进程卡死
//   close:crashed   渲染进程崩溃
// 窗口一关进程就没了，所以关闭守卫的每种场景各跑一轮；对话窗由 ALGO_SMOKE_CLOSE_ANSWER 按脚本应答。
//
// 两个必须的启动参数，都是「这个开发环境」的限制，不是产品行为：
//   --no-sandbox        本机的进程沙箱不允许 Chromium 起它的二级沙箱，会直接 STATUS_BREAKPOINT
//   --user-data-dir     默认的 %APPDATA% 在受限环境里不可写，Chromium 会在 ready 前 ACCESS_VIOLATION
// 真实用户机器上这两个参数一个都不需要，所以它们只出现在冒烟脚本里，不进打包配置。
import { spawn } from 'node:child_process'
import { mkdirSync, chmodSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const electronPath = require('electron') // Node 环境下返回 electron 可执行文件路径
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const shot = join(root, 'out', 'smoke.png')
const tmp = join(root, '.tmp')
const userData = join(tmp, 'userdata')
const fixture = join(tmp, 'fixture')

// 固定 fixture：顶层一个 C++ 文件（会被点击打开），另有两个目录验证树结构
const files = {
  'main.cpp': `#include <bits/stdc++.h>
using namespace std;

// 两数之和：哈希表，O(n)
vector<int> twoSum(vector<int>& nums, int target) {
    unordered_map<int, int> pos;
    for (int i = 0; i < (int)nums.size(); ++i) {
        auto it = pos.find(target - nums[i]);
        if (it != pos.end()) return {it->second, i};
        pos[nums[i]] = i;
    }
    return {};
}
`,
  'answer.py': 'a, b = map(int, input().split())\nprint(a + b)\n',
  'completion.cpp': `#include <bits/stdc++.h>
using namespace std;
int main() {
    vector<int> v;
    v.pu
}
`,
  'other.cpp': 'int helper() { return 1; }\n',
  'leetcode/0001-two-sum/README.md': '# 1. 两数之和\n\n给定一个整数数组 nums 和一个整数目标值 target。\n',
  'luogu/P1001/solution.py': 'a, b = map(int, input().split())\nprint(a + b)\n'
}

/** 关闭守卫探针只跑探针本身：别的步骤一律关掉，一轮几秒钟 */
const LEAN = {
  ALGO_SMOKE_CLICK_FILES: '0',
  ALGO_SMOKE_PALETTE: '0',
  ALGO_SMOKE_RUN: '0',
  ALGO_SMOKE_OJ: '0',
  ALGO_SMOKE_SYNC: '0',
  ALGO_SMOKE_LSP: '0',
  ALGO_SMOKE_IME: '0',
  ALGO_SMOKE_UI: '0'
}

const RUNS = [
  { name: 'main', shot: true, env: {} },
  {
    name: 'close:guards',
    env: { ...LEAN, ALGO_SMOKE_CLOSE_PROBE: 'guards', ALGO_SMOKE_CLOSE_ANSWER: 'cancel,cancel,primary', ALGO_SMOKE_FAKE_UPDATE: '1' }
  },
  { name: 'close:discard', env: { ...LEAN, ALGO_SMOKE_CLOSE_PROBE: 'discard', ALGO_SMOKE_CLOSE_ANSWER: 'secondary' } },
  { name: 'close:clean', env: { ...LEAN, ALGO_SMOKE_CLOSE_PROBE: 'clean' } },
  {
    name: 'close:save-failed',
    env: { ...LEAN, ALGO_SMOKE_CLOSE_PROBE: 'save-failed', ALGO_SMOKE_CLOSE_ANSWER: 'primary,cancel' }
  },
  { name: 'close:hang', env: { ...LEAN, ALGO_SMOKE_CLOSE_PROBE: 'hang', ALGO_SMOKE_CLOSE_ANSWER: 'primary' } },
  { name: 'close:crashed', env: { ...LEAN, ALGO_SMOKE_CLOSE_PROBE: 'crashed' } }
]

/** 每轮从干净的现场开始：否则上一轮的 session.json 会恢复出额外标签，被改过的 fixture 也会串到下一轮 */
function resetScene() {
  mkdirSync(userData, { recursive: true })
  try {
    rmSync(fixture, { recursive: true, force: true })
  } catch {
    // 「保存失败」那一轮把 main.cpp 设成了只读；进程若没能恢复属性，这里补上再删
    for (const rel of Object.keys(files)) {
      try {
        chmodSync(join(fixture, rel), 0o666)
      } catch {
        // 文件本来就不存在
      }
    }
    rmSync(fixture, { recursive: true, force: true })
  }
  for (const [rel, content] of Object.entries(files)) {
    const full = join(fixture, rel)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content, 'utf8')
  }
  rmSync(join(userData, 'session.json'), { force: true })
  rmSync(shot, { force: true })
}

function envFor(run) {
  const env = {
    ...process.env,
    ALGO_SMOKE: '1',
    ALGO_OPEN_DIR: fixture,
    ALGO_SMOKE_CLICK_FILES: process.env.ALGO_SMOKE_CLICK_FILES ?? '2',
    ALGO_SMOKE_PALETTE: process.env.ALGO_SMOKE_PALETTE ?? '1',
    ALGO_SMOKE_RUN: process.env.ALGO_SMOKE_RUN ?? '1',
    ALGO_SMOKE_OJ: process.env.ALGO_SMOKE_OJ ?? '1',
    ALGO_SMOKE_SYNC: process.env.ALGO_SMOKE_SYNC ?? '1',
    ALGO_SMOKE_LSP: process.env.ALGO_SMOKE_LSP ?? '1',
    ALGO_SMOKE_IME: process.env.ALGO_SMOKE_IME ?? '1',
    ALGO_SMOKE_UI: process.env.ALGO_SMOKE_UI ?? '1',
    ALGO_DISABLE_UPDATE: process.env.ALGO_DISABLE_UPDATE ?? '1',
    ALGO_LSP_FAKE_SERVER:
      process.env.ALGO_LSP_FAKE_SERVER ??
      join(root, 'src', 'main', 'core', 'lsp', '__fixtures__', 'fake-server.mjs'),
    ALGO_OJ_FIXTURE: join(root, 'src', 'main', 'core', 'oj', '__fixtures__')
  }
  // 见 scripts/dev.mjs 的注释
  delete env.ELECTRON_RUN_AS_NODE
  // 探针相关的开关不从外层环境继承：每一轮由这张表决定，免得上一次调试时设的值悄悄生效
  delete env.ALGO_SMOKE_CLOSE_PROBE
  delete env.ALGO_SMOKE_CLOSE_ANSWER
  delete env.ALGO_SMOKE_FAKE_UPDATE
  // 假更新器只有在自动更新没被禁用时才会被接上；它不联网、不安装，禁不禁用都不碰 GitHub
  if (run.env.ALGO_SMOKE_FAKE_UPDATE) delete env.ALGO_DISABLE_UPDATE
  return { ...env, ...run.env }
}

/** 启动一轮，等它退出，返回退出码 */
function launch(env) {
  return new Promise((resolve) => {
    const child = spawn(
      electronPath,
      ['.', '--no-sandbox', `--user-data-dir=${userData}`, ...process.argv.slice(2)],
      { cwd: root, stdio: 'inherit', env }
    )

    // 外部看门狗：应用内那个 120s 看门狗要等渲染进程加载完才会启动。如果窗口根本没起来、
    // 或者测试开关没生效，没有这一行脚本就会永远挂着。
    const watchdog = setTimeout(() => {
      console.error('[smoke] 外部看门狗：150s 未结束，强制结束')
      child.kill()
      resolve(2)
    }, 150_000)

    child.on('error', (err) => {
      clearTimeout(watchdog)
      console.error(`[smoke] 启动失败：${err.message}`)
      resolve(1)
    })
    child.on('exit', (code) => {
      clearTimeout(watchdog)
      resolve(code ?? 1)
    })
  })
}

const only = process.env.ALGO_SMOKE_ONLY?.split(',').map((name) => name.trim()).filter(Boolean)
for (const name of only ?? []) {
  if (!RUNS.some((run) => run.name === name)) {
    console.error(`[smoke] 没有「${name}」这一轮。可选：${RUNS.map((run) => run.name).join('、')}`)
    process.exit(2)
  }
}
const runs = RUNS.filter((run) => {
  if (only) return only.includes(run.name)
  if (run.name.startsWith('close:') && process.env.ALGO_SMOKE_CLOSE === '0') return false
  return true
})

const started = Date.now()
const failed = []
for (const run of runs) {
  resetScene()
  const code = await launch(envFor(run))
  const hasShot = existsSync(shot)
  if (code === 0 && (!run.shot || hasShot)) {
    console.log(`[smoke] ${run.name}: PASS${run.shot ? `，截图：${shot}` : ''}`)
  } else {
    console.error(`[smoke] ${run.name}: FAIL，exit=${code}${run.shot && !hasShot ? '，没有截图' : ''}`)
    failed.push(run.name)
  }
}

console.log(
  `[smoke] ${runs.length - failed.length}/${runs.length} 轮通过，用时 ${Math.round((Date.now() - started) / 1000)}s` +
    (failed.length ? `；失败：${failed.join('、')}` : '')
)
process.exit(failed.length ? 1 : 0)
