import type { Tab } from '../state/store'
import Icon from './Icon'

interface Props {
  tabs: Tab[]
  activePath: string | null
  onActivate: (path: string) => void
  onClose: (path: string) => void
}

export default function Tabs({ tabs, activePath, onActivate, onClose }: Props) {
  if (tabs.length === 0) return null

  return (
    <div className="tabbar" data-testid="tabbar">
      {tabs.map((tab) => {
        const dirty = tab.dirty
        return (
          <div
            key={tab.path}
            className={`tab${tab.path === activePath ? ' is-active' : ''}`}
            title={tab.path}
            data-tab={tab.path}
            onClick={() => onActivate(tab.path)}
            onAuxClick={(e) => {
              if (e.button === 1) onClose(tab.path)
            }}
          >
            <Icon name={tab.name} size={13} className="tab-icon" />
            <span className="tab-name">{tab.name}</span>
            {dirty && <span className="tab-dirty" title="未保存">●</span>}
            <button
              className="tab-close"
              title="关闭 (Ctrl+W)"
              onClick={(e) => {
                e.stopPropagation()
                onClose(tab.path)
              }}
            >
              ×
            </button>
          </div>
        )
      })}
    </div>
  )
}
