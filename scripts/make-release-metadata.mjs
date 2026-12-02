// 签名后重新生成 latest.yml 与 SHA256SUMS.txt。
//
// 签名会改变安装器哈希，未签名阶段生成的 latest.yml 不能继续使用；
// 这个脚本只依赖 node:crypto，不引入额外依赖。
//
// 用法：
//   node scripts/make-release-metadata.mjs --version 0.2.1 --dir release/signed --out release
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

function arg(name, fallback = null) {
  const index = process.argv.indexOf(name)
  if (index === -1 || index + 1 >= process.argv.length) return fallback
  return process.argv[index + 1]
}

const version = arg('--version')
if (!version || !/^[0-9A-Za-z][0-9A-Za-z._-]*$/.test(version)) {
  console.error('缺少或非法的 --version，例如 --version 0.2.1')
  process.exit(1)
}

const dir = resolve(arg('--dir', 'release/signed'))
const out = resolve(arg('--out', 'release'))
const x64Name = `Algo-Studio-${version}-x64.exe`
const portableName = `Algo-Studio-${version}-portable.exe`
const files = [x64Name, portableName]

for (const name of files) {
  const target = join(dir, name)
  if (!existsSync(target)) {
    console.error(`找不到签名产物: ${target}`)
    process.exit(1)
  }
}

function digest(name) {
  const body = readFileSync(join(dir, name))
  return {
    sha512: createHash('sha512').update(body).digest('base64'),
    sha256: createHash('sha256').update(body).digest('hex'),
    size: body.length
  }
}

const x64 = digest(x64Name)
const portable = digest(portableName)

mkdirSync(out, { recursive: true })

const latest = `version: ${version}
files:
  - url: ${x64Name}
    sha512: ${x64.sha512}
    size: ${x64.size}
path: ${x64Name}
sha512: ${x64.sha512}
releaseDate: '${new Date().toISOString()}'
`
const latestPath = join(out, 'latest.yml')
writeFileSync(latestPath, latest, 'utf8')

const latestBody = readFileSync(latestPath)
const latestSha256 = createHash('sha256').update(latestBody).digest('hex')
const checksums = [
  `${x64.sha256}  ${x64Name}`,
  `${portable.sha256}  ${portableName}`,
  `${latestSha256}  latest.yml`,
  ''
].join('\n')
writeFileSync(join(out, 'SHA256SUMS.txt'), checksums, 'utf8')

console.log(`latest.yml: ${latestPath}`)
console.log(`x64: ${x64.size} bytes, sha256=${x64.sha256}`)
console.log(`portable: ${portable.size} bytes, sha256=${portable.sha256}`)
