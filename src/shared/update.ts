export type UpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'disabled'

export interface UpdateStatus {
  state: UpdateState
  currentVersion: string
  version: string | null
  notes: string | null
  percent: number
  message: string
  lastCheckedAt: string | null
}
