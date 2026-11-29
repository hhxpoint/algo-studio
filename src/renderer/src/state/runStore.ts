import { create } from 'zustand'
import type { RunResult, ToolchainInfo } from '../../../shared/api'

interface RunState {
  open: boolean
  running: boolean
  stdin: string
  expected: string
  toolchains: ToolchainInfo[]
  result: RunResult | null
  error: string | null

  setOpen: (open: boolean) => void
  toggle: () => void
  setStdin: (value: string) => void
  setExpected: (value: string) => void
  setToolchains: (list: ToolchainInfo[]) => void
  setRunning: (running: boolean) => void
  setResult: (result: RunResult | null) => void
  setError: (error: string | null) => void
  reset: () => void
}

export const useRun = create<RunState>((set) => ({
  open: false,
  running: false,
  stdin: '',
  expected: '',
  toolchains: [],
  result: null,
  error: null,

  setOpen: (open) => set({ open }),
  toggle: () => set((s) => ({ open: !s.open })),
  setStdin: (stdin) => set({ stdin }),
  setExpected: (expected) => set({ expected }),
  setToolchains: (toolchains) => set({ toolchains }),
  setRunning: (running) => set({ running }),
  setResult: (result) => set({ result, error: null }),
  setError: (error) => set({ error, result: null }),
  reset: () => set({ result: null, error: null })
}))
