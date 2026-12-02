import { useRef, type PointerEvent } from 'react'
import { DesktopService } from '../bindings/github.com/SilkageNet/codex-switch/desktop'

type Drag = {
  id: number
  pointer: number
  sequence: number
  x: number
  y: number
  dx: number
  dy: number
  frame: number
  moving: boolean
}

export function useWindowDrag(enabled: boolean, onGrab: () => void) {
  const drag = useRef<Drag>(null)
  const lastID = useRef(0)

  function finish(event: PointerEvent, usePosition: boolean) {
    const current = drag.current
    if (!current || current.pointer !== event.pointerId) return
    drag.current = null
    cancelAnimationFrame(current.frame)
    if (usePosition) updatePosition(current, event)
    if (current.moving) move(current, true)
  }

  return {
    onPointerDown(event: PointerEvent) {
      const target = event.target
      if (!enabled || !event.isPrimary || event.button !== 0 || !(target instanceof Element)) return
      if (!target.closest('[data-window-drag]') || target.closest('button, input, select, a, summary')) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      onGrab()
      drag.current = {
        id: ++lastID.current,
        pointer: event.pointerId,
        sequence: 0,
        x: event.screenX,
        y: event.screenY,
        dx: 0,
        dy: 0,
        frame: 0,
        moving: false,
      }
    },
    onPointerMove(event: PointerEvent) {
      const current = drag.current
      if (!current || current.pointer !== event.pointerId) return
      updatePosition(current, event)
      if (!current.moving || current.frame) return
      current.frame = requestAnimationFrame(() => {
        current.frame = 0
        move(current, false)
      })
    },
    onPointerUp: (event: PointerEvent) => finish(event, true),
    onPointerCancel: (event: PointerEvent) => finish(event, false),
    onLostPointerCapture: (event: PointerEvent) => finish(event, false),
  }
}

function updatePosition(drag: Drag, event: PointerEvent) {
  drag.dx = Math.round(event.screenX - drag.x)
  drag.dy = Math.round(event.screenY - drag.y)
  drag.moving ||= Math.abs(drag.dx) + Math.abs(drag.dy) >= 3
}

function move(drag: Drag, finished: boolean) {
  void DesktopService.MoveHUD(drag.id, ++drag.sequence, drag.dx, drag.dy, finished)
}
