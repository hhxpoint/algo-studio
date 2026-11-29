import { useEffect, useMemo, useState } from 'react'
import type { TreeNode } from '../types'

interface Props {
  tree: TreeNode[]
  rootName: string
  currentPath: string | null
  onOpen: (node: TreeNode) => void
}

interface RowProps {
  node: TreeNode
  depth: number
  expanded: Set<string>
  toggle: (path: string) => void
  currentPath: string | null
  onOpen: (node: TreeNode) => void
}

function Row({ node, depth, expanded, toggle, currentPath, onOpen }: RowProps) {
  const isDir = node.type === 'dir'
  const isOpen = expanded.has(node.path)
  const isActive = node.path === currentPath

  return (
    <>
      <div
        className={`tree-row${isActive ? ' is-active' : ''}`}
        style={{ paddingLeft: 8 + depth * 13 }}
        onClick={() => (isDir ? toggle(node.path) : onOpen(node))}
        title={node.path}
        data-path={node.path}
        data-type={node.type}
      >
        <span className="tree-twisty">{isDir ? (isOpen ? '▾' : '▸') : ''}</span>
        <span className={`tree-name${isDir ? ' is-dir' : ''}`}>{node.name}</span>
      </div>
      {isDir && isOpen &&
        node.children?.map((child) => (
          <Row
            key={child.path}
            node={child}
            depth={depth + 1}
            expanded={expanded}
            toggle={toggle}
            currentPath={currentPath}
            onOpen={onOpen}
          />
        ))}
    </>
  )
}

export default function FileTree({ tree, rootName, currentPath, onOpen }: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  // 打开工作区时，默认展开第一层目录
  const topDirs = useMemo(
    () => tree.filter((n) => n.type === 'dir').map((n) => n.path),
    [tree]
  )
  useEffect(() => {
    setExpanded(new Set(topDirs))
  }, [topDirs])

  const toggle = (path: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  return (
    <div className="tree">
      <div className="tree-root" title={rootName}>
        {rootName}
      </div>
      {tree.map((node) => (
        <Row
          key={node.path}
          node={node}
          depth={0}
          expanded={expanded}
          toggle={toggle}
          currentPath={currentPath}
          onOpen={onOpen}
        />
      ))}
    </div>
  )
}
