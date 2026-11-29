// 开发启动器。
// 存在的唯一理由：某些沙箱 / CI 环境会注入 ELECTRON_RUN_AS_NODE=1，
// 这会让 electron.exe 退化成纯 Node，require('electron') 只返回一个路径字符串，
// 主进程第一行 app.isPackaged 就炸。这里显式清掉，保证 npm run dev 在任何环境都能起。
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

const cli = join(root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js')
const child = spawn(process.execPath, [cli, 'dev', ...process.argv.slice(2)], {
  cwd: root,
  stdio: 'inherit',
  env
})

child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
