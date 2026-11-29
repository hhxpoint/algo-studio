// 冒烟测试：构建产物必须能真正启动、渲染出画面、且渲染进程无 console.error。
// 用法：npm run smoke
//
// 两个必须的启动参数，都是「这个开发环境」的限制，不是产品行为：
//   --no-sandbox        本机的进程沙箱不允许 Chromium 起它的二级沙箱，会直接 STATUS_BREAKPOINT
//   --user-data-dir     默认的 %APPDATA% 在受限环境里不可写，Chromium 会在 ready 前 ACCESS_VIOLATION
// 真实用户机器上这两个参数一个都不需要，所以它们只出现在冒烟脚本里，不进打包配置。
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const electronPath = require('electron') // Node 环境下返回 electron 可执行文件路径
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const shot = join(root, 'out', 'smoke.png')
const userData = join(root, '.tmp', 'userdata')

mkdirSync(userData, { recursive: true })
if (existsSync(shot)) rmSync(shot)

const env = { ...process.env, ALGO_SMOKE: '1' }
delete env.ELECTRON_RUN_AS_NODE // 见 scripts/dev.mjs 的注释

const child = spawn(
  electronPath,
  ['.', '--no-sandbox', `--user-data-dir=${userData}`, ...process.argv.slice(2)],
  { cwd: root, stdio: 'inherit', env }
)

child.on('exit', (code) => {
  if (code === 0 && existsSync(shot)) {
    console.log(`[smoke] PASS，截图：${shot}`)
    process.exit(0)
  }
  console.error(`[smoke] FAIL，exit=${code}，截图存在=${existsSync(shot)}`)
  process.exit(code || 1)
})
