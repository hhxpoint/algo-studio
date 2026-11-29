// 构建启动器。
// Monaco 的全语言包在打包时要吃掉 2GB 以上的堆，Node 默认上限（约 2GB）会直接 OOM：
// CI 上表现为 "Ineffective mark-compacts near heap limit"，本地则是构建时间忽长忽短。
// 这里统一把堆抬到 4GB；顺带把 TEMP 指到项目内，避开 Windows 上 esbuild 删临时文件被拒的问题。
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const tmp = join(root, '.tmp')
mkdirSync(tmp, { recursive: true })

const env = {
  ...process.env,
  NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --max-old-space-size=4096`.trim(),
  TEMP: tmp,
  TMP: tmp
}

const cli = join(root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js')
const child = spawn(process.execPath, [cli, 'build', ...process.argv.slice(2)], {
  cwd: root,
  stdio: 'inherit',
  env
})

child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
