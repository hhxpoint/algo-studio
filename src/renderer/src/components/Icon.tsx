import type { ReactNode } from 'react'

export type FileKind =
  | 'cpp'
  | 'header'
  | 'python'
  | 'markdown'
  | 'json'
  | 'text'
  | 'image'
  | 'shell'
  | 'config'
  | 'file'

export type UiKind =
  | 'folder'
  | 'folder-open'
  | 'book'
  | 'refresh'
  | 'play'
  | 'search'
  | 'bug'
  | 'stop'
  | 'step-over'
  | 'step-in'
  | 'step-out'
export type IconKind = FileKind | UiKind

const KIND_BY_EXT: Record<string, FileKind> = {
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  c: 'cpp',
  h: 'header',
  hpp: 'header',
  hh: 'header',
  hxx: 'header',
  py: 'python',
  pyw: 'python',
  md: 'markdown',
  markdown: 'markdown',
  json: 'json',
  jsonc: 'json',
  txt: 'text',
  log: 'text',
  in: 'text',
  out: 'text',
  ans: 'text',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  svg: 'image',
  webp: 'image',
  ico: 'image',
  bmp: 'image',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  bat: 'shell',
  cmd: 'shell',
  ps1: 'shell',
  toml: 'config',
  yaml: 'config',
  yml: 'config',
  ini: 'config',
  cfg: 'config',
  conf: 'config'
}

export function fileKind(name: string): FileKind {
  const dot = name.lastIndexOf('.')
  if (dot < 0) return 'file'
  return KIND_BY_EXT[name.slice(dot + 1).toLowerCase()] ?? 'file'
}

const STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.4,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const
}

function glyph(kind: IconKind): ReactNode {
  switch (kind) {
    case 'cpp':
      return (
        <g {...STROKE}>
          <path d="M9.9 5.3a3.2 3.2 0 1 0 0 5.4" />
          <path d="M11.7 6.6v3M10.2 8.1h3" />
        </g>
      )
    case 'header':
      return (
        <g {...STROKE}>
          <path d="M6.1 3.4 5 12.6M11 3.4l-1.1 9.2M3.6 6.2h9M3.2 9.8h9" />
        </g>
      )
    case 'python':
      return (
        <g {...STROKE}>
          <rect className="fi-py-a" x="3.3" y="2.9" width="6.1" height="6.1" rx="2.1" />
          <rect className="fi-py-b" x="6.6" y="7" width="6.1" height="6.1" rx="2.1" />
          <circle className="fi-py-dot-a" cx="6.1" cy="5.1" r="0.85" stroke="none" />
          <circle className="fi-py-dot-b" cx="10" cy="10.9" r="0.85" stroke="none" />
        </g>
      )
    case 'markdown':
      return (
        <g {...STROKE}>
          <rect x="2.7" y="3.2" width="10.6" height="9.6" rx="2" />
          <path d="M8 5.4v5.2M5.9 8.4 8 10.5l2.1-2.1" />
        </g>
      )
    case 'json':
      return (
        <g {...STROKE}>
          <path d="M6.2 3.3c-1.5 0-2 .7-2 2v.8c0 .8-.5 1.3-1.3 1.5.8.2 1.3.7 1.3 1.5v.8c0 1.3.5 2 2 2" />
          <path d="M9.8 3.3c1.5 0 2 .7 2 2v.8c0 .8.5 1.3 1.3 1.5-.8.2-1.3.7-1.3 1.5v.8c0 1.3-.5 2-2 2" />
        </g>
      )
    case 'text':
      return (
        <g {...STROKE}>
          <rect x="3.4" y="2.6" width="9.2" height="10.8" rx="1.7" />
          <path d="M5.7 5.6h4.6M5.7 8.1h4.6M5.7 10.6h3.2" />
        </g>
      )
    case 'image':
      return (
        <g {...STROKE}>
          <rect x="2.7" y="3.2" width="10.6" height="9.6" rx="2" />
          <circle cx="5.9" cy="6.3" r="1" />
          <path d="m3.3 11.5 3.2-2.8 2 2 2.1-2.1 1.9 1.9" />
        </g>
      )
    case 'shell':
      return (
        <g {...STROKE}>
          <rect x="2.7" y="3.2" width="10.6" height="9.6" rx="2" />
          <path d="m5.3 6.2 2.2 1.9-2.2 1.9M8.6 10.2h2.6" />
        </g>
      )
    case 'config':
      return (
        <g {...STROKE}>
          <path d="M3 5.1h10M3 8h10M3 10.9h10" />
          <circle cx="6.1" cy="5.1" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="10.1" cy="8" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="5" cy="10.9" r="1.35" fill="currentColor" stroke="none" />
        </g>
      )
    case 'folder':
    case 'folder-open':
      return (
        <g {...STROKE}>
          <path
            d="M2.5 4.5h4.2l1.4 1.7h5.4v6.3H2.5z"
            fill="currentColor"
            fillOpacity="0.14"
          />
          {kind === 'folder-open' && (
            <path
              d="M2.6 11.9 4.3 7.5h10.9l-2 4.4z"
              fill="currentColor"
              fillOpacity="0.24"
            />
          )}
        </g>
      )
    case 'book':
      return (
        <g {...STROKE}>
          <path d="M3.1 3.2h4.3c.7 0 1.2.5 1.2 1.2v8.3c0-.7-.5-1.2-1.2-1.2H3.1z" />
          <path d="M12.9 3.2H8.6c-.7 0-1.2.5-1.2 1.2v8.3c0-.7.5-1.2 1.2-1.2h4.3z" />
        </g>
      )
    case 'refresh':
      return (
        <g {...STROKE}>
          <path d="M12.7 8a4.7 4.7 0 1 1-1.4-3.4" />
          <path d="M12.9 2.7v2.7h-2.7" />
        </g>
      )
    case 'play':
      return (
        <g {...STROKE}>
          <path d="M5.2 3.8 12 8l-6.8 4.2z" fill="currentColor" fillOpacity="0.18" />
        </g>
      )
    case 'search':
      return (
        <g {...STROKE}>
          <circle cx="7.1" cy="7.1" r="3.7" />
          <path d="m10.1 10.1 3.2 3.2" />
        </g>
      )
    case 'bug':
      return (
        <g {...STROKE}>
          <ellipse cx="8" cy="8.9" rx="3.1" ry="3.9" fill="currentColor" fillOpacity="0.14" />
          <path d="M8 5V3.1M6 5.3 5 3.7M10 5.3l1-1.6" />
          <path d="M4.9 8H2.7M11.1 8h2.2M4.9 10.6l-2 1.2M11.1 10.6l2 1.2M5.6 12.1 4.8 13.6M10.4 12.1l.8 1.5" />
        </g>
      )
    case 'stop':
      return (
        <g {...STROKE}>
          <rect x="4.2" y="4.2" width="7.6" height="7.6" rx="1.8" fill="currentColor" />
        </g>
      )
    case 'step-over':
      return (
        <g {...STROKE}>
          <path d="M2.9 10.1c0-3.4 2.5-5 5.2-5h4.1" />
          <path d="m9.8 2.7 2.4 2.4-2.4 2.4" />
          <circle cx="4.4" cy="12" r="1.35" fill="currentColor" stroke="none" />
        </g>
      )
    case 'step-in':
      return (
        <g {...STROKE}>
          <path d="M8 2.6v7.1" />
          <path d="m5.2 7.3 2.8 2.8 2.8-2.8" />
          <circle cx="8" cy="12.8" r="1.35" fill="currentColor" stroke="none" />
        </g>
      )
    case 'step-out':
      return (
        <g {...STROKE}>
          <path d="M8 11.2V4.1" />
          <path d="m5.2 6.5 2.8-2.8 2.8 2.8" />
          <circle cx="8" cy="13" r="1.2" fill="currentColor" stroke="none" />
        </g>
      )
    default:
      return (
        <g {...STROKE}>
          <path d="M4.2 2.4h4.7l3 3v8.2H4.2z" />
          <path d="M8.9 2.4v3h3" />
        </g>
      )
  }
}

interface Props {
  kind?: IconKind
  name?: string
  open?: boolean
  size?: number
  className?: string
}

export default function Icon({ kind, name, open, size = 14, className }: Props) {
  const base: IconKind = kind ?? fileKind(name ?? '')
  const resolved: IconKind = base === 'folder' && open ? 'folder-open' : base
  return (
    <span
      className={`icon icon-${resolved}${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg width={size} height={size} viewBox="0 0 16 16">
        {glyph(resolved)}
      </svg>
    </span>
  )
}
