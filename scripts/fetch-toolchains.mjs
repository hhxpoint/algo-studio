// 下载并裁剪安装包内置的 C++ / Python 工具链与语言服务。
//
// 产物放到 vendor/toolchains（gitignored），electron-builder 通过 extraResources
// 打包进 resources/toolchains。已经存在时默认跳过，可用 --force 强制重下。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { promises as fs, existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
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

// ---------- gdb（C++ 调试）----------
// gdb 及依赖取自 MSYS2 的 mingw64 仓库（清华/中科大镜像），只挑运行必需的 exe / dll。
// libpython3.14.dll 依赖 api-ms-win-core-path-l1-1-0.dll，个别精简版 Windows 缺这个
// API set，所以随包带一个转发到 kernelbase 的小垫片（scripts/assets 下，4KB）。
const GDB_VERSION = '18.1-4'
const MSYS_MIRRORS = [
  'https://mirrors.tuna.tsinghua.edu.cn/msys2/mingw/mingw64',
  'https://mirrors.ustc.edu.cn/msys2/mingw/mingw64'
]
const GDB_PACKAGES = [
  {
    pkg: `mingw-w64-x86_64-gdb-${GDB_VERSION}-any.pkg.tar.zst`,
    sha256: '843e5f0cce9958d5aeb97206231f28340c22637490634b6e0d2771d0fff4309b',
    files: ['gdb.exe']
  },
  {
    pkg: 'mingw-w64-x86_64-libgcc-16.2.0-7-any.pkg.tar.zst',
    sha256: '6d1311b397ba33be542fd46bae3de60338bfd967e95e221847f01269e98983b8',
    files: ['libgcc_s_seh-1.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-libstdc++-16.2.0-7-any.pkg.tar.zst',
    sha256: '578db695632bdb5bafd716958c4caa62560f3de2633680b258ae6f684201276d',
    files: ['libstdc++-6.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-expat-2.9.0-1-any.pkg.tar.zst',
    sha256: 'd81be70f6e22b988f00564bb16a2769347a6321964c99042d8ed8a7ed72b4829',
    files: ['libexpat-1.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-gmp-6.3.0-3-any.pkg.tar.zst',
    sha256: '5a179a5338dedb2cf75bb231fdafea22b3305699cfa041baccb75a7247370665',
    files: ['libgmp-10.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-libiconv-1.19.1-1-any.pkg.tar.zst',
    sha256: '50e915aa36fdbe6c84acc8954e939275609ba051cdb4eeeff3884453c28efde0',
    files: ['libiconv-2.dll', 'libcharset-1.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-gettext-runtime-1.0-1-any.pkg.tar.zst',
    sha256: 'be68d7f260633284b910c588c6d82ee304a81c8817a686d2cd9df83f872c27af',
    files: ['libintl-8.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-xz-5.8.5-1-any.pkg.tar.zst',
    sha256: 'b91ecf5279a4840452ecf9c7cf4975bade19d778b0af2e64e64e6adcd2846e08',
    files: ['liblzma-5.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-mpfr-4.2.2-4-any.pkg.tar.zst',
    sha256: '53a417dde8892ab5df955a924d3e90ed8945b0103bd7ca672b0bef6b900ce78c',
    files: ['libmpfr-6.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-ncurses-6.6-5-any.pkg.tar.zst',
    sha256: 'e5fe94f481b71cf2cdb9220470480954c619ede961c89fc9d2108d992f40e1d6',
    files: ['libncursesw6.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-python-3.14.9-1-any.pkg.tar.zst',
    sha256: 'fe436b12531e89223bdf2354bef6bc08c6e654bf9a71e6b037557f5c953cd0ce',
    files: ['libpython3.14.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-readline-8.3.003-1-any.pkg.tar.zst',
    sha256: 'b943d7e2a61ac6e0304eac11cdcee15370a8c2ccee5b84487f8ad6c1e103d66c',
    files: ['libreadline8.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-libwinpthread-14.0.0.r98.g19f5121a2-1-any.pkg.tar.zst',
    sha256: '565a7ac155098633ce66096c02c98f274127111758fd25d3f0e5451c4cd21120',
    files: ['libwinpthread-1.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-xxhash-0.8.4-1-any.pkg.tar.zst',
    sha256: 'ebedfe755c51f6485f8bc607071486e25dc35553ac6e596e06dc519a5b20a7d6',
    files: ['libxxhash.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-zlib-1.4-3-any.pkg.tar.zst',
    sha256: '5b9d8501886814d21a621635c28855737218c21dac97701a71b66e4ae8cd5e7e',
    files: ['libz-1.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-zstd-1.6.0-1-any.pkg.tar.zst',
    sha256: 'a923bc374cafd840cc05d7a35cafe84b3a8623469afe47c847ebc77509f82d7d',
    files: ['libzstd.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-pcre2-10.50-2-any.pkg.tar.zst',
    sha256: 'bce52874e5fa65990e479db6ee3312b18346a0e757456fa43ca41b21bfd279b5',
    files: ['libpcre2-posix-3.dll', 'libpcre2-8-0.dll']
  },
  {
    pkg: 'mingw-w64-x86_64-termcap-1.3.1-8-any.pkg.tar.zst',
    sha256: '205ece965d693274f200ff6c15bca8d29a093860951aeb4dbb9660817c255cc0',
    files: ['libtermcap-0.dll']
  }
]
/** MSYS2 的包是 zstd 压缩的 tar；Node 自带的 zlib 解不了，用 Windows 自带的 bsdtar */
const BS_TAR = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')

function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

async function ensureMsysPackage(pkg, sha256) {
  const target = join(downloads, 'msys2', pkg)
  if (existsSync(target) && sha256File(target) === sha256) return target
  await fs.mkdir(dirname(target), { recursive: true })
  let lastError = null
  for (const mirror of MSYS_MIRRORS) {
    const url = `${mirror}/${pkg}`
    console.log(`[toolchains] 下载 ${url}`)
    try {
      const response = await fetch(url, { redirect: 'follow' })
      if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
      const temp = `${target}.part`
      await pipeline(Readable.fromWeb(response.body), createWriteStream(temp))
      if (sha256File(temp) !== sha256) throw new Error('sha256 不匹配')
      await fs.rename(temp, target)
      return target
    } catch (error) {
      lastError = error
      console.warn(`[toolchains] 镜像失败：${String(error)}`)
    }
  }
  throw new Error(`下载 gdb 依赖失败 ${pkg}：${String(lastError)}`)
}

async function fetchGdb(force) {
  const target = join(vendor, 'gdb')
  const marker = join(target, 'bin', 'gdb.exe')
  if (!force && existsSync(marker)) return
  if (!existsSync(BS_TAR)) {
    throw new Error('缺少 Windows 自带的 bsdtar（System32\\tar.exe），无法解压 gdb 依赖')
  }
  const temp = join(work, 'gdb')
  await fs.rm(temp, { recursive: true, force: true })
  await fs.mkdir(temp, { recursive: true })
  const staged = []
  for (const entry of GDB_PACKAGES) {
    const archive = await ensureMsysPackage(entry.pkg, entry.sha256)
    const members = entry.files.map((file) => `mingw64/bin/${file}`)
    execFileSync(BS_TAR, ['-xf', archive, '-C', temp, ...members], { stdio: 'ignore' })
    for (const file of entry.files) staged.push(join(temp, 'mingw64', 'bin', file))
  }
  await fs.rm(target, { recursive: true, force: true })
  await fs.mkdir(join(target, 'bin'), { recursive: true })
  for (const file of staged) {
    await fs.copyFile(file, join(target, 'bin', basename(file)))
  }
  const stub = join(root, 'scripts', 'assets', 'api-ms-win-core-path-l1-1-0.dll')
  if (existsSync(stub)) {
    await fs.copyFile(stub, join(target, 'bin', 'api-ms-win-core-path-l1-1-0.dll'))
  }
  await fs.writeFile(
    join(target, 'THIRD_PARTY.md'),
    `# gdb ${GDB_VERSION}（MSYS2 mingw64）\n\n` +
      '- 项目：https://sourceware.org/gdb/（GPL-3.0-or-later）\n' +
      '- 二进制来源：MSYS2 mingw64 仓库 https://packages.msys2.org/（经清华/中科大镜像下载）\n' +
      '- 随包只带 gdb.exe 及运行所需 DLL；源码可从 https://sourceware.org/git/?p=binutils-gdb.git 获取。\n' +
      '- libpython3.14.dll 依赖的 api-ms-win-core-path-l1-1-0.dll 由本项目提供转发垫片（转发到 kernelbase）。\n',
    'utf8'
  )
}

async function main() {
  const force = process.argv.includes('--force')
  await fs.mkdir(vendor, { recursive: true })
  await fs.mkdir(work, { recursive: true })
  await fetchW64(force)
  await fetchPython(force)
  await fetchClangd(force)
  await fetchPyright(force)
  await fetchGdb(force)
  await fs.writeFile(
    join(vendor, 'README.md'),
    `# 内置工具链\n\n` +
      `- w64devkit ${W64_VERSION}（GCC C++）\n` +
      `- Python ${PYTHON_VERSION} embeddable\n` +
      `- clangd ${CLANGD_VERSION}\n` +
      `- pyright ${PYRIGHT_VERSION}\n` +
      `- gdb ${GDB_VERSION}（C++ 调试，MSYS2 mingw64）\n\n` +
      `这些文件由 \`npm run fetch:toolchains\` 下载，不提交进 Git；打包时进入 resources/toolchains。\n`,
    'utf8'
  )
  console.log('[toolchains] 完成')
}

await main()
