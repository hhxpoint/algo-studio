import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import type { LspSettings } from '../../../shared/lsp'

export const DEFAULT_LSP_SETTINGS: LspSettings = {
  clangdPath: '',
  pyrightPath: ''
}

function settingsPath(userDataDir: string): string {
  return path.join(userDataDir, 'lsp-settings.json')
}

export async function readLspSettings(userDataDir: string): Promise<LspSettings> {
  try {
    const raw = await fs.readFile(settingsPath(userDataDir), 'utf8')
    const parsed = JSON.parse(raw) as Partial<LspSettings>
    return {
      clangdPath: typeof parsed.clangdPath === 'string' ? parsed.clangdPath : '',
      pyrightPath: typeof parsed.pyrightPath === 'string' ? parsed.pyrightPath : ''
    }
  } catch {
    return { ...DEFAULT_LSP_SETTINGS }
  }
}

export async function writeLspSettings(
  userDataDir: string,
  patch: Partial<LspSettings>
): Promise<LspSettings> {
  const current = await readLspSettings(userDataDir)
  const next: LspSettings = {
    clangdPath: patch.clangdPath !== undefined ? patch.clangdPath.trim() : current.clangdPath,
    pyrightPath: patch.pyrightPath !== undefined ? patch.pyrightPath.trim() : current.pyrightPath
  }
  await fs.mkdir(userDataDir, { recursive: true })
  const target = settingsPath(userDataDir)
  const tmp = `${target}.tmp`
  await fs.writeFile(tmp, JSON.stringify(next, null, 2), 'utf8')
  await fs.rename(tmp, target)
  return next
}
