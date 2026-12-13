import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  applySettingsPatch,
  isBranch,
  sanitizeStoredSettings,
  sanitizeSyncState
} from './validate'

const base = DEFAULT_SETTINGS

describe('同步设置的校验', () => {
  it('合法的 patch 合并进去；没提供的字段保持原样', () => {
    const current = { ...base, owner: 'old', tokenEnc: 'dpapi:abc' }
    const result = applySettingsPatch(current, {
      owner: 'hhxpoint',
      repo: 'algo',
      branch: 'release/v1',
      intervalMinutes: 10,
      enabled: true
    })
    expect(result.errors).toEqual([])
    expect(result.settings).toEqual({
      owner: 'hhxpoint',
      repo: 'algo',
      branch: 'release/v1',
      intervalMinutes: 10,
      enabled: true,
      tokenEnc: 'dpapi:abc'
    })
    // 传入的对象不被改动
    expect(current.owner).toBe('old')
  })

  it('首尾空白被裁掉；值为 undefined 的字段按「没提供」处理', () => {
    const result = applySettingsPatch(base, { owner: '  hhxpoint  ', repo: undefined, enabled: undefined })
    expect(result.errors).toEqual([])
    expect(result.settings.owner).toBe('hhxpoint')
    expect(result.settings.repo).toBe(base.repo)
  })

  it('仓库还没填（空字符串）是允许的，由状态提示去催', () => {
    const result = applySettingsPatch(base, { owner: '', repo: '' })
    expect(result.errors).toEqual([])
    expect(result.settings).toMatchObject({ owner: '', repo: '' })
  })

  it('往 owner / repo / branch 里塞路径的写法一律拒绝', () => {
    const hostile = [
      { owner: 'a/b' },
      { owner: 'x?y=1' },
      { owner: '-leading' },
      { owner: 'a'.repeat(40) },
      { repo: '../../user' },
      { repo: '..' },
      { repo: '.' },
      { repo: 'a b' },
      { repo: 'a/b' },
      { branch: 'x/../../other' },
      { branch: 'main?per_page=1' },
      { branch: 'main#frag' },
      { branch: 'a b' },
      { branch: '-main' },
      { branch: 'a\\b' },
      { branch: 'a..b' },
      { branch: '' }
    ]
    for (const patch of hostile) {
      const result = applySettingsPatch(base, patch)
      expect(result.errors.length, JSON.stringify(patch)).toBeGreaterThan(0)
      // 拒绝的时候一个字都不改
      expect(result.settings).toBe(base)
    }
  })

  it('带斜杠的分支名是合法的', () => {
    expect(isBranch('release/v1')).toBe(true)
    expect(isBranch('feature/a-b_c.d')).toBe(true)
    expect(isBranch('feature//x')).toBe(false)
    expect(isBranch('feature/.lock')).toBe(false)
  })

  it('同步间隔：NaN、非数字、越界都拒绝。此前 NaN 会让定时器变成 1 毫秒一次', () => {
    for (const intervalMinutes of [NaN, '5', 0, -1, 61, Infinity, null]) {
      const result = applySettingsPatch(base, { intervalMinutes })
      expect(result.errors.length, `intervalMinutes=${String(intervalMinutes)}`).toBe(1)
      expect(result.settings).toBe(base)
    }
    for (const intervalMinutes of [1, 60, 5]) {
      expect(applySettingsPatch(base, { intervalMinutes }).errors).toEqual([])
    }
  })

  it('enabled 必须是布尔值', () => {
    expect(applySettingsPatch(base, { enabled: 'yes' }).errors.length).toBe(1)
    expect(applySettingsPatch(base, { enabled: true }).settings.enabled).toBe(true)
  })

  it('新令牌以明文带回，由调用方去加密；密文在这里不动', () => {
    const result = applySettingsPatch({ ...base, tokenEnc: 'old' }, { token: '  ghp_abcdefghijklmnopqrstuvwxyz0123456789  ' })
    expect(result.errors).toEqual([])
    expect(result.token).toBe('ghp_abcdefghijklmnopqrstuvwxyz0123456789')
    expect(result.settings.tokenEnc).toBe('old')
  })

  it('令牌留空表示不修改；带空白或太短的拒绝', () => {
    const keep = applySettingsPatch({ ...base, tokenEnc: 'old' }, { token: '' })
    expect(keep.errors).toEqual([])
    expect(keep.token).toBeUndefined()
    expect(keep.settings.tokenEnc).toBe('old')

    expect(applySettingsPatch(base, { token: 'ghp_a b' }).errors.length).toBe(1)
    expect(applySettingsPatch(base, { token: 'short' }).errors.length).toBe(1)
    expect(applySettingsPatch(base, { token: 12345678 }).errors.length).toBe(1)
  })

  it('clearToken：请求清除已保存的令牌', () => {
    const result = applySettingsPatch({ ...base, tokenEnc: 'old' }, { clearToken: true })
    expect(result.clearToken).toBe(true)
    // 不写成布尔值的 clearToken 不算数
    expect(applySettingsPatch(base, { clearToken: 'yes' }).clearToken).toBe(false)
  })

  it('任何字段出错时整份拒绝：同一份 patch 里合法的字段也不生效', () => {
    const result = applySettingsPatch(base, { owner: 'hhxpoint', intervalMinutes: NaN })
    expect(result.errors.map((e) => e.field)).toEqual(['intervalMinutes'])
    expect(result.settings).toBe(base)
    expect(result.token).toBeUndefined()
  })

  it('不是对象的 patch 直接拒绝', () => {
    for (const patch of [null, undefined, 'x', 42, []]) {
      expect(applySettingsPatch(base, patch).errors.length).toBe(1)
    }
  })
})

describe('读回磁盘上的设置', () => {
  it('坏掉的字段回落到默认值，其余保留', () => {
    expect(
      sanitizeStoredSettings({
        owner: 'hhxpoint',
        repo: { nested: true },
        branch: 'dev',
        intervalMinutes: 'fast',
        enabled: true,
        tokenEnc: 'dpapi:abc'
      })
    ).toEqual({
      owner: 'hhxpoint',
      repo: base.repo,
      branch: 'dev',
      intervalMinutes: base.intervalMinutes,
      enabled: true,
      tokenEnc: 'dpapi:abc'
    })
  })

  it('整个文件不是对象：全部默认', () => {
    for (const raw of [null, 'oops', 42, []]) expect(sanitizeStoredSettings(raw)).toEqual(base)
  })

  it('令牌密文只认字符串', () => {
    expect(sanitizeStoredSettings({ tokenEnc: { broken: true } }).tokenEnc).toBeNull()
    expect(sanitizeStoredSettings({}).tokenEnc).toBeNull()
  })
})

describe('读回同步状态', () => {
  it('合法的状态原样读回', () => {
    const state = { repoKey: 'o/r@main', files: { 'a.cpp': 'sha-a' }, lastCommit: 'abc', lastSyncAt: 't' }
    expect(sanitizeSyncState(state)).toEqual(state)
  })

  it('不是对象、缺 repoKey、files 不是对象：当作从没同步过', () => {
    // 这个文件决定哪些远端文件会被删除，坏账不能用来删文件
    for (const raw of [null, 'x', [], { files: {} }, { repoKey: 'o/r' }, { repoKey: 'o/r', files: [] }, { repoKey: 7, files: {} }]) {
      expect(sanitizeSyncState(raw), JSON.stringify(raw)).toBeNull()
    }
  })

  it('files 里哈希不是字符串的条目被丢弃', () => {
    expect(sanitizeSyncState({ repoKey: 'k', files: { 'a.cpp': 'sha', 'b.cpp': 42, 'c.cpp': null } })).toEqual({
      repoKey: 'k',
      files: { 'a.cpp': 'sha' },
      lastCommit: null,
      lastSyncAt: null
    })
  })
})
