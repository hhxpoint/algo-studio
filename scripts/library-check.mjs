// 校验内置题库。用法：npm run library:check
//
// 两道关卡：
//   1. 结构检查（library.test.ts）：题目文件都登记了、题号连续、元数据完整、
//      测试数据确定且互不相同、样例是测试数据的一部分。不需要工具链，npm test 里也会跑。
//   2. 参考解法实测（library.verify.test.ts）：C++ 和 Python 的参考解法要在每道题的
//      每组测试数据上得到 AC。需要真实的编译器与解释器，所以平时是跳过的。
//
// 这条命令把两道都打开，并且要求工具链必须可用——正式校验题库时不接受「跳过」。
// 没有内置工具链的机器先运行 npm run fetch:toolchains。
import { spawn } from 'node:child_process'

const child = spawn(
  process.execPath,
  ['node_modules/vitest/vitest.mjs', 'run', 'src/main/core/oj/library'],
  {
    stdio: 'inherit',
    env: { ...process.env, ALGO_VERIFY_LIBRARY: '1', ALGO_LIBRARY_CHECK: '1' }
  }
)

child.on('error', (err) => {
  console.error(`[library-check] 启动失败：${err.message}`)
  process.exit(1)
})
child.on('exit', (code) => process.exit(code ?? 1))
