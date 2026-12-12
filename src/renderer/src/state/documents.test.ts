import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearDocuments,
  closeDocument,
  documentText,
  inspectDocument,
  isDocumentDirty,
  markDocumentSaved,
  openDocument,
  setDocumentText
} from './documents'

beforeEach(() => clearDocuments())

describe('文档表', () => {
  it('打开时以当前内容作为保存基线', () => {
    openDocument('/a.cpp', 'int main() {}')
    expect(documentText('/a.cpp')).toBe('int main() {}')
    expect(isDocumentDirty('/a.cpp')).toBe(false)
  })

  it('重复打开不会覆盖已有（可能是脏的）正文', () => {
    openDocument('/a.cpp', 'v1')
    setDocumentText('/a.cpp', 'v2')
    openDocument('/a.cpp', 'disk')
    expect(documentText('/a.cpp')).toBe('v2')
  })

  it('只有脏标记翻转时返回 true', () => {
    openDocument('/a.cpp', 'v1')
    expect(setDocumentText('/a.cpp', 'v2')).toBe(true) // 干净 -> 脏
    expect(setDocumentText('/a.cpp', 'v3')).toBe(false) // 一直脏
    expect(setDocumentText('/a.cpp', 'v1')).toBe(true) // 撤销回基线 -> 干净
    expect(isDocumentDirty('/a.cpp')).toBe(false)
  })

  it('未登记的文档返回 null，不凭空造条目', () => {
    expect(setDocumentText('/missing.cpp', 'x')).toBeNull()
    expect(inspectDocument('/missing.cpp')).toBeUndefined()
  })

  it('保存以 written 为基线，写盘期间的输入仍算脏', () => {
    openDocument('/a.cpp', 'v1')
    setDocumentText('/a.cpp', 'v2')
    expect(markDocumentSaved('/a.cpp', 'v1')).toBe(true)
    expect(markDocumentSaved('/a.cpp', 'v2')).toBe(false)
  })

  it('关闭与清空都会释放内存', () => {
    openDocument('/a.cpp', 'v1')
    openDocument('/b.cpp', 'v2')
    closeDocument('/a.cpp')
    expect(documentText('/a.cpp')).toBeUndefined()
    clearDocuments()
    expect(documentText('/b.cpp')).toBeUndefined()
  })
})
