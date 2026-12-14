/**
 * 文件树和全工作区搜索共用的目录规则。两边必须一致：树里看不到的东西，
 * 搜索也不该搜出来，否则用户会以为文件丢了或者搜索坏了。
 */

/** 不进的目录：依赖、构建产物、IDE 缓存。文件很多，而且没人会在里面找自己的代码 */
export const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'release',
  'build',
  '.vite',
  '.cache',
  '__pycache__',
  '.idea',
  '.vs'
])

/** 再深的目录就不进了：正常的工作区到不了这么深，到了多半是符号链接绕回来了 */
export const MAX_SCAN_DEPTH = 8

/** 隐藏的文件和目录一律跳过，只有 .gitignore 例外：它经常要改，也经常要搜 */
export function isHiddenEntry(name: string): boolean {
  return name.startsWith('.') && name !== '.gitignore'
}
