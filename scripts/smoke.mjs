// 冒烟测试：构建产物必须能真正启动、渲染出画面、点开文件、且渲染进程无 console.error。
// 用法：npm run smoke
//
// 两个必须的启动参数，都是「这个开发环境」的限制，不是产品行为：
//   --no-sandbox        本机的进程沙箱不允许 Chromium 起它的二级沙箱，会直接 STATUS_BREAKPOINT
//   --user-data-dir     默认的 %APPDATA% 在受限环境里不可写，Chromium 会在 ready 前 ACCESS_VIOLATION
// 真实用户机器上这两个参数一个都不需要，所以它们只出现在冒烟脚本里，不进打包配置。
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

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

mkdirSync(userData, { recursive: true })
rmSync(fixture, { recursive: true, force: true })
for (const [rel, content] of Object.entries(files)) {
  const full = join(fixture, rel)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content, 'utf8')
}
if (existsSync(shot)) rmSync(shot)
// 每次冒烟从干净的现场开始：否则上一轮的 session.json 会恢复出额外标签，截图不可复现
rmSync(join(userData, 'session.json'), { force: true })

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
delete env.ELECTRON_RUN_AS_NODE // 见 scripts/dev.mjs 的注释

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
  process.exit(2)
}, 150_000)

child.on('exit', (code) => {
  clearTimeout(watchdog)
  if (code === 0 && existsSync(shot)) {
    console.log(`[smoke] PASS，截图：${shot}`)
    process.exit(0)
  }
  console.error(`[smoke] FAIL，exit=${code}，截图存在=${existsSync(shot)}`)
  process.exit(code || 1)
})
