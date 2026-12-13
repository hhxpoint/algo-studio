/**
 * 只在非正式安装包里生效的测试开关。
 *
 * ALGO_SMOKE*、ALGO_OPEN_DIR、ALGO_LSP_FAKE_SERVER、ALGO_OJ_FIXTURE、ALGO_SYNC_TOKEN 这些变量
 * 是给 npm test / npm run smoke / 本地联调用的。npm run smoke 与 npm run dev 跑在
 * 「electron .」上，vitest 跑在纯 Node 上；用户装到的安装包里，这些变量一律读不到——
 * 测试钩子留在生产入口里，就等于给正式版留了一扇后门：
 * 一个环境变量就能让安装包去执行指定路径上的脚本、或者拿指定的 token 去同步。
 *
 * 正当的运行时覆盖（ALGO_TOOLCHAIN_DIR、ALGO_BUILD_DIR、ALGO_DISABLE_UPDATE、
 * ALGO_CLANGD_PATH 等）不在此列，它们在安装包里同样有效。
 */

/**
 * 是不是正式安装包里的进程。判定规则单独抽出来是为了能直接单测：
 * - 纯 Node（vitest）里没有 versions.electron，不是；
 * - 用「electron .」启动（npm run smoke / npm run dev）时 defaultApp 为 true，不是
 *   （Electron 文档：只有作为参数交给默认应用启动时，主进程里 defaultApp 才为 true）；
 * - 其余运行在 Electron 里的情况，包括以 Node 模式启动的子进程，都按正式安装包对待。
 */
export function detectPackaged(
  electronVersion: string | undefined,
  defaultApp: boolean | undefined
): boolean {
  return Boolean(electronVersion) && !defaultApp
}

export function isPackagedBuild(): boolean {
  return detectPackaged(process.versions.electron, process.defaultApp)
}

/** 读取测试开关；正式安装包里恒为 undefined */
export function testEnv(name: string): string | undefined {
  return isPackagedBuild() ? undefined : process.env[name]
}
