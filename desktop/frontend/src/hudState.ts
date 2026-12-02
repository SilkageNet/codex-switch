export type HUDState =
  | { phase: 'collapsed' }
  | { phase: 'opening' | 'preview' | 'leaving'; id: string }
  | { phase: 'pinned'; id: string | null }
  | { phase: 'closing'; id: string | null; mode: 'preview' | 'pinned' }

export type HUDEvent =
  | { type: 'hover' | 'unhover'; id: string }
  | { type: 'select'; id: string | null; toggle?: boolean }
  | { type: 'enter' | 'leave' | 'collapse' }
  | { type: 'timer'; expected: HUDState }

export const collapsed: HUDState = { phase: 'collapsed' }
export const hoverDelay = 380
export const leaveDelay = 220
export const closingDuration = 135

export function hudMode(state: HUDState): 'collapsed' | 'preview' | 'pinned' {
  if (state.phase === 'closing') return state.mode
  if (state.phase === 'opening') return 'collapsed'
  return state.phase === 'leaving' ? 'preview' : state.phase
}

export function updateHUD(state: HUDState, event: HUDEvent): HUDState {
  switch (event.type) {
    case 'hover':
      if (state.phase === 'pinned' || (state.phase === 'closing' && state.mode === 'pinned')) return state
      if (state.phase === 'opening' && state.id === event.id) return state
      return { phase: hudMode(state) === 'preview' ? 'preview' : 'opening', id: event.id }
    case 'unhover':
      return state.phase === 'opening' && state.id === event.id ? collapsed : state
    case 'select':
      if (state.phase === 'pinned' && state.id === event.id && event.toggle) {
        return { phase: 'closing', id: state.id, mode: 'pinned' }
      }
      return { phase: 'pinned', id: event.id }
    case 'enter':
      if (state.phase === 'leaving') return { phase: 'preview', id: state.id }
      if (state.phase === 'closing' && state.mode === 'preview' && state.id !== null) {
        return { phase: 'preview', id: state.id }
      }
      return state
    case 'leave':
      if (state.phase === 'opening') return collapsed
      if (state.phase === 'preview') return { phase: 'leaving', id: state.id }
      return state
    case 'collapse': {
      if (state.phase === 'collapsed' || state.phase === 'closing') return state
      const mode = hudMode(state)
      return mode === 'collapsed' ? collapsed : { phase: 'closing', id: state.id, mode }
    }
    case 'timer':
      if (state !== event.expected) return state
      if (state.phase === 'opening') return { phase: 'preview', id: state.id }
      if (state.phase === 'leaving') return { phase: 'closing', id: state.id, mode: 'preview' }
      return state.phase === 'closing' ? collapsed : state
  }
}
