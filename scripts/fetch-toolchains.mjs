// 下载并裁剪安装包内置的 C++ / Python 工具链与语言服务。
//
// 产物放到 vendor/toolchains（gitignored），electron-builder 通过 extraResources
// 打包进 resources/toolchains。已经存在时默认跳过，可用 --force 强制重下。
import { execFileSync } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { promises as fs, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import extract from 'extract-zip'
import * as tar from 'tar'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const vendor = join(root, 'vendor', 'toolchains')
const downloads = join(root, '.tmp', 'toolchain-downloads')
const work = join(root, '.tmp', 'toolchain-work')
const seven = (await import('7zip-bin')).path7za

const W64_VERSION = '2.11.0'
const PYTHON_VERSION = '3.12.8'
const CLANGD_VERSION = '23.1.0'
const PYRIGHT_VERSION = '1.1.414'

const assets = {
  w64: {
    file: `w64devkit-x64-${W64_VERSION}.7z.exe`,
    url: `https://github.com/skeeto/w64devkit/releases/download/v${W64_VERSION}/w64devkit-x64-${W64_VERSION}.7z.exe`
  },
  python: {
    file: `python-${PYTHON_VERSION}-embed-amd64.zip`,
    url: `https://www.python.org/ftp/python/${PYTHON_VERSION}/python-${PYTHON_VERSION}-embed-amd64.zip`
  },
  clangd: {
    file: `clangd-windows-${CLANGD_VERSION}.zip`,
    url: `https://github.com/clangd/clangd/releases/download/${CLANGD_VERSION}/clangd-windows-${CLANGD_VERSION}.zip`
  },
  pyright: {
    file: `pyright-${PYRIGHT_VERSION}.tgz`,
    url: `https://registry.npmjs.org/pyright/-/pyright-${PYRIGHT_VERSION}.tgz`
  }
}

async function ensureDownload(asset) {
  const target = join(downloads, asset.file)
  if (existsSync(target) && (await fs.stat(target)).size > 0) return target
  await fs.mkdir(downloads, { recursive: true })
  console.log(`[toolchains] 下载 ${asset.url}`)
  const response = await fetch(asset.url, { redirect: 'follow' })
  if (!response.ok || !response.body) {
    throw new Error(`下载失败 ${response.status} ${asset.url}`)
  }
  const temp = `${target}.part`
  await pipeline(Readable.fromWeb(response.body), createWriteStream(temp))
  await fs.rename(temp, target)
  return target
}

async function copyDir(from, to) {
  await fs.rm(to, { recursive: true, force: true })
  await fs.mkdir(dirname(to), { recursive: true })
  await fs.cp(from, to, { recursive: true })
}

async function extractZip(file, destination) {
  await fs.rm(destination, { recursive: true, force: true })
  await fs.mkdir(destination, { recursive: true })
  await extract(file, { dir: resolve(destination) })
}

async function extractSeven(file, destination) {
  await fs.rm(destination, { recursive: true, force: true })
  await fs.mkdir(destination, { recursive: true })
  execFileSync(seven, ['x', file, `-o${destination}`, '-y'], { stdio: 'ignore' })
}

async function fetchW64(force) {
  const target = join(vendor, 'mingw64')
  const marker = join(target, 'bin', 'g++.exe')
  if (!force && existsSync(marker)) return
  const archive = await ensureDownload(assets.w64)
  const temp = join(work, 'w64')
  console.log('[toolchains] 解压 w64devkit')
  await extractSeven(archive, temp)
  const source = join(temp, 'w64devkit')
  if (!existsSync(join(source, 'bin', 'g++.exe'))) {
    throw new Error('w64devkit 解压后找不到 bin/g++.exe')
  }
  await fs.rm(target, { recursive: true, force: true })
  await fs.mkdir(join(target, 'bin'), { recursive: true })
  for (const file of ['g++.exe', 'as.exe', 'ld.exe']) {
    await fs.copyFile(join(source, 'bin', file), join(target, 'bin', file))
  }
  for (const dir of ['include', 'lib', 'libexec']) {
    await copyDir(join(source, dir), join(target, dir))
  }
  for (const file of ['COPYING.MinGW-w64-runtime.txt', 'README.md', 'VERSION.txt']) {
    if (existsSync(join(source, file))) {
      await fs.copyFile(join(source, file), join(target, file))
    }
  }
  await fs.writeFile(
    join(target, 'THIRD_PARTY.md'),
    `# w64devkit ${W64_VERSION}\n\n` +
      '- 项目：https://github.com/skeeto/w64devkit\n' +
      '- 许可证与源码：https://github.com/skeeto/w64devkit（含 GCC / binutils / mingw-w64）\n' +
      '- 本安装包只内置 C++ 编译所需文件：g++、as、ld、libexec、include、lib。\n',
    'utf8'
  )
}

async function fetchPython(force) {
  const target = join(vendor, 'python')
  if (!force && existsSync(join(target, 'python.exe'))) return
  const archive = await ensureDownload(assets.python)
  console.log('[toolchains] 解压 Python embeddable')
  await extractZip(archive, target)
}

async function fetchClangd(force) {
  const target = join(vendor, 'clangd')
  if (!force && existsSync(join(target, 'bin', 'clangd.exe'))) return
  const archive = await ensureDownload(assets.clangd)
  const temp = join(work, 'clangd')
  console.log('[toolchains] 解压 clangd')
  await extractZip(archive, temp)
  const entries = await fs.readdir(temp, { withFileTypes: true })
  const dir = entries.find((entry) => entry.isDirectory() && entry.name.startsWith('clangd_'))
  if (!dir) throw new Error('clangd zip 结构异常')
  await copyDir(join(temp, dir.name), target)
}

async function fetchPyright(force) {
  const target = join(vendor, 'pyright')
  if (!force && existsSync(join(target, 'langserver.index.js'))) return
  const archive = await ensureDownload(assets.pyright)
  const temp = join(work, 'pyright')
  await fs.rm(temp, { recursive: true, force: true })
  await fs.mkdir(temp, { recursive: true })
  console.log('[toolchains] 解压 pyright')
  await tar.x({ file: archive, cwd: temp })
  await copyDir(join(temp, 'package'), target)
}

async function main() {
  const force = process.argv.includes('--force')
  await fs.mkdir(vendor, { recursive: true })
  await fs.mkdir(work, { recursive: true })
  await fetchW64(force)
  await fetchPython(force)
  await fetchClangd(force)
  await fetchPyright(force)
  await fs.writeFile(
    join(vendor, 'README.md'),
    `# 内置工具链\n\n` +
      `- w64devkit ${W64_VERSION}（GCC C++）\n` +
      `- Python ${PYTHON_VERSION} embeddable\n` +
      `- clangd ${CLANGD_VERSION}\n` +
      `- pyright ${PYRIGHT_VERSION}\n\n` +
      `这些文件由 \`npm run fetch:toolchains\` 下载，不提交进 Git；打包时进入 resources/toolchains。\n`,
    'utf8'
  )
  console.log('[toolchains] 完成')
}

await main()
