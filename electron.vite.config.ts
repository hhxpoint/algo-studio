import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        // 直接指到 monaco 的 ESM 目录：绕开它的 exports 表，
        // 才能在 monaco-core.ts 里精确挑选需要装载的 contrib 与语言
        '@monaco': resolve('node_modules/monaco-editor/esm/vs')
      }
    },
    plugins: [react()]
  }
})
