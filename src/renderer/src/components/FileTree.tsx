import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { createPortal } from 'react-dom'
import type { TreeNode } from '../types'
import Icon from './Icon'

export interface TreeActions {
  onCreate: (parent: TreeNode | null, kind: 'file' | 'dir') => void
  onRename: (node: TreeNode) => void
  onTrash: (node: TreeNode) => void
  onReveal: (node: TreeNode) => void
}

interface Props {
  tree: TreeNode[]
  rootName: string
  currentPath: string | null
  onOpen: (node: TreeNode) => void
  actions?: TreeActions
}

interface RowProps {
  node: TreeNode
  depth: number
  expanded: Set<string>
  toggle: (path: string) => void
  currentPath: string | null
  onOpen: (node: TreeNode) => void
  onMenu: (event: ReactMouseEvent, node: TreeNode) => void
}

function Row({ node, depth, expanded, toggle, currentPath, onOpen, onMenu }: RowProps) {
  const isDir = node.type === 'dir'
  const isOpen = expanded.has(node.path)
  const isActive = node.path === currentPath

  return (
    <>
      <div
        className={`tree-row${isActive ? ' is-active' : ''}`}
        style={{ paddingLeft: 8 }}
        onClick={() => (isDir ? toggle(node.path) : onOpen(node))}
        onContextMenu={(e) => onMenu(e, node)}
        title={node.path}
        data-path={node.path}
        data-type={node.type}
      >
        {Array.from({ length: depth }, (_, level) => (
          <span key={level} className="tree-guide" aria-hidden="true" />
        ))}
        <span className="tree-twisty">{isDir ? (isOpen ? '▾' : '▸') : ''}</span>
        <Icon
          kind={isDir ? 'folder' : undefined}
          name={isDir ? undefined : node.name}
          open={isOpen}
          size={14}
          className="tree-icon"
        />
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
            onMenu={onMenu}
          />
        ))}
    </>
  )
}

interface MenuState {
  x: number
  y: number
  node: TreeNode | null
}

export default function FileTree({ tree, rootName, currentPath, onOpen, actions }: Props) {
  // 第一层目录默认展开；之后文件树刷新（保存、外部改动）不能把用户展开的目录收回去。
  // 切换工作区时 App 用 rootName 作为 key 让组件重新挂载。
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(tree.filter((n) => n.type === 'dir').map((n) => n.path))
  )
  const [menu, setMenu] = useState<MenuState | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const toggle = (path: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  const openMenu = (event: ReactMouseEvent, node: TreeNode | null): void => {
    if (!actions) return
    event.preventDefault()
    event.stopPropagation()
    const width = 172
    const height = node ? 132 : 80
    setMenu({
      x: Math.max(4, Math.min(event.clientX, window.innerWidth - width)),
      y: Math.max(4, Math.min(event.clientY, window.innerHeight - height)),
      node
    })
  }

  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent): void => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(null)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setMenu(null)
    }
    const close = (): void => setMenu(null)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    }
  }, [menu])

  const pick = (run: () => void): void => {
    setMenu(null)
    run()
  }

  return (
    <div
      className="tree"
      onContextMenu={(e) => {
        const inRow = (e.target as HTMLElement).closest('.tree-row')
        if (!inRow) openMenu(e, null)
      }}
    >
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
          onMenu={openMenu}
        />
      ))}

      {menu && actions
        ? createPortal(
            <div
              ref={menuRef}
              className="tree-menu"
              style={{ left: menu.x, top: menu.y }}
              role="menu"
            >
              {(menu.node === null || menu.node.type === 'dir') && (
                <>
                  <button
                    className="tree-menu-item"
                    role="menuitem"
                    onClick={() => pick(() => actions.onCreate(menu.node, 'file'))}
                  >
                    新建文件
                  </button>
                  <button
                    className="tree-menu-item"
                    role="menuitem"
                    onClick={() => pick(() => actions.onCreate(menu.node, 'dir'))}
                  >
                    新建文件夹
                  </button>
                  <div className="tree-menu-sep" />
                </>
              )}
              {menu.node ? (
                <>
                  <button
                    className="tree-menu-item"
                    role="menuitem"
                    onClick={() => pick(() => actions.onRename(menu.node as TreeNode))}
                  >
                    重命名
                  </button>
                  <button
                    className="tree-menu-item is-danger"
                    role="menuitem"
                    onClick={() => pick(() => actions.onTrash(menu.node as TreeNode))}
                  >
                    删除（回收站）
                  </button>
                  <div className="tree-menu-sep" />
                  <button
                    className="tree-menu-item"
                    role="menuitem"
                    onClick={() => pick(() => actions.onReveal(menu.node as TreeNode))}
                  >
                    在资源管理器中显示
                  </button>
                </>
              ) : (
                <div className="tree-menu-hint">右键文件或文件夹可重命名、删除</div>
              )}
            </div>,
            document.body
          )
        : null}
    </div>
  )
}
