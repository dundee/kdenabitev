import { useEffect, useRef, useState, type PointerEvent } from 'react'

const WIDE_QUERY = '(min-width: 761px)' // keep in sync with the media queries in index.css

/** True for the side-by-side desktop layout, false for the phone layout with the bottom sheet. */
export function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE_QUERY).matches)
  useEffect(() => {
    const mq = window.matchMedia(WIDE_QUERY)
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}

export type SheetPos = 'hidden' | 'peek' | 'half' | 'full'

/** Height of the collapsed sheet: drag handle + heading + about one and a half results. */
export const SHEET_PEEK = 200
/** Height of the hidden sheet: just the drag handle, the rest of the screen is map. */
export const SHEET_HIDDEN = 30
/** Space left above the fully expanded sheet so the filter chips stay reachable. */
const SHEET_TOP_GAP = 72
const ORDER: SheetPos[] = ['hidden', 'peek', 'half', 'full']
/** Where a tap on the handle goes from each position. */
const TAP_NEXT: Record<SheetPos, SheetPos> = { hidden: 'peek', peek: 'half', half: 'full', full: 'peek' }
const POS_KEY = 'kdenabit.sheet.v1'

function loadPos(): SheetPos {
  try {
    const p = localStorage.getItem(POS_KEY) as SheetPos | null
    // Remember whether the user prefers the map alone; larger positions reopen collapsed.
    return p === 'hidden' ? 'hidden' : 'peek'
  } catch {
    return 'peek'
  }
}

/**
 * Bottom sheet with four snap positions (hidden = handle only). Drag the handle to resize, tap it to step to the next
 * position. `height` follows the finger while dragging; `restingHeight` is the snapped height.
 */
export function useSheet() {
  const [pos, setPos] = useState<SheetPos>(loadPos)
  const [drag, setDrag] = useState<number | null>(null)
  const [vh, setVh] = useState(() => window.innerHeight)
  const start = useRef<{ y: number; h: number; moved: boolean } | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(POS_KEY, pos)
    } catch {
      /* ignore */
    }
  }, [pos])

  useEffect(() => {
    const on = () => setVh(window.innerHeight)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])

  const heights: Record<SheetPos, number> = {
    hidden: SHEET_HIDDEN,
    peek: SHEET_PEEK,
    half: Math.max(SHEET_PEEK + 80, Math.round(vh * 0.5)),
    full: Math.max(SHEET_PEEK + 160, vh - SHEET_TOP_GAP),
  }
  const restingHeight = heights[pos]
  const height = drag ?? restingHeight

  const handlers = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      e.currentTarget.setPointerCapture(e.pointerId)
      start.current = { y: e.clientY, h: restingHeight, moved: false }
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const st = start.current
      if (!st) return
      const dy = st.y - e.clientY
      if (Math.abs(dy) > 5) st.moved = true
      if (st.moved) setDrag(Math.min(Math.max(st.h + dy, SHEET_HIDDEN), heights.full))
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const st = start.current
      start.current = null
      if (!st) return
      if (!st.moved) {
        setPos(TAP_NEXT[pos])
      } else {
        const h = st.h + (st.y - e.clientY)
        setPos(ORDER.reduce((best, p) => (Math.abs(heights[p] - h) < Math.abs(heights[best] - h) ? p : best)))
      }
      setDrag(null)
    },
    onPointerCancel() {
      start.current = null
      setDrag(null)
    },
  }

  return { pos, setPos, height, restingHeight, dragging: drag !== null, handlers }
}
