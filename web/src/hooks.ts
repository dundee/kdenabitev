import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'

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

// ---------------------------------------------------------------- bottom sheet (phones)
// See docs/adr/0001-mobilni-seznam.md for the behaviour and the reasons behind it.

export type SheetPos = 'hidden' | 'half' | 'full'

/** Height of the hidden sheet: handle + one row with the heading and the "show list" button. */
export const SHEET_HIDDEN = 56
/** Space left above the fully expanded sheet so the filter chips stay reachable. */
const SHEET_TOP_GAP = 72
const ORDER: SheetPos[] = ['hidden', 'half', 'full']
/** Release speed (px/ms) above which the sheet moves on to the next position in that direction. */
const FLING_SPEED = 0.4
const VELOCITY_WINDOW_MS = 100
const POS_KEY = 'kdenabit.sheet.v2'

/** Opens hidden unless the list was expanded last time. */
function loadPos(): SheetPos {
  try {
    return localStorage.getItem(POS_KEY) === 'full' ? 'full' : 'hidden'
  } catch {
    return 'hidden'
  }
}

/**
 * Bottom sheet with three snap positions. The whole sheet is draggable: dragging resizes the
 * sheet until it is fully expanded, only then the content scrolls; at the top of the content,
 * dragging down shrinks the sheet again. Attach with `bind` (a callback ref) on the sheet element;
 * the scrollable part inside it must carry `data-sheet-scroll`.
 */
export function useSheet() {
  const [pos, setPos] = useState<SheetPos>(loadPos)
  const [drag, setDrag] = useState<number | null>(null)
  const [vh, setVh] = useState(() => window.innerHeight)

  useEffect(() => {
    if (pos === 'half') return // remember only hidden vs. expanded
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
    half: Math.round(vh * 0.5),
    full: Math.max(Math.round(vh * 0.5) + 100, vh - SHEET_TOP_GAP),
  }
  const restingHeight = heights[pos]

  // Gesture handlers are attached once; they read the current state through this ref.
  const live = useRef({ pos, heights })
  useEffect(() => {
    live.current = { pos, heights }
  })

  /** Where to settle after a drag that ended at height `h` moving at `v` px/ms (positive = growing). */
  const settle = useCallback((h: number, v: number): SheetPos => {
    const hs = live.current.heights
    if (v > FLING_SPEED) return ORDER.find((p) => hs[p] > h + 1) ?? 'full'
    if (v < -FLING_SPEED) return [...ORDER].reverse().find((p) => hs[p] < h - 1) ?? 'hidden'
    return ORDER.reduce((best, p) => (Math.abs(hs[p] - h) < Math.abs(hs[best] - h) ? p : best))
  }, [])

  const clamp = (h: number) => Math.min(Math.max(h, SHEET_HIDDEN), live.current.heights.full)

  const bind = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return
      let g: { y0: number; h0: number; mode: 'sheet' | 'scroll' | null; samples: { y: number; t: number }[] } | null =
        null

      const onStart = (e: TouchEvent) => {
        g =
          e.touches.length === 1
            ? {
                y0: e.touches[0].clientY,
                h0: live.current.heights[live.current.pos],
                mode: null,
                samples: [{ y: e.touches[0].clientY, t: performance.now() }],
              }
            : null
      }
      const onMove = (e: TouchEvent) => {
        if (!g || e.touches.length !== 1) return
        const y = e.touches[0].clientY
        const dy = y - g.y0 // > 0: finger moves down
        if (g.mode === null) {
          if (dy === 0) return
          // Decide on the first movement, before the browser starts scrolling natively.
          const scroller = el.querySelector<HTMLElement>('[data-sheet-scroll]')
          const onHandle = (e.target as Element).closest('[data-sheet-handle]')
          const atTop = !scroller || scroller.scrollTop <= 0
          const expanded = live.current.pos === 'full'
          g.mode = !expanded || onHandle || (dy > 0 && atTop) ? 'sheet' : 'scroll'
        }
        if (g.mode !== 'sheet') return
        if (e.cancelable) e.preventDefault()
        g.samples = [...g.samples.slice(-10), { y, t: performance.now() }]
        setDrag(clamp(g.h0 - dy))
      }
      const onEnd = () => {
        const gesture = g
        g = null
        if (!gesture || gesture.mode !== 'sheet') return
        // Release velocity over the last ~100 ms, so a pause at the start doesn't dilute a flick.
        const last = gesture.samples[gesture.samples.length - 1]
        const first = gesture.samples.find((s) => last.t - s.t <= VELOCITY_WINDOW_MS) ?? last
        const ref = first === last && gesture.samples.length > 1 ? gesture.samples[gesture.samples.length - 2] : first
        const v = last.t > ref.t ? (ref.y - last.y) / (last.t - ref.t) : 0
        setPos(settle(clamp(gesture.h0 - (last.y - gesture.y0)), v))
        setDrag(null)
      }

      el.addEventListener('touchstart', onStart, { passive: true })
      el.addEventListener('touchmove', onMove, { passive: false })
      el.addEventListener('touchend', onEnd)
      el.addEventListener('touchcancel', onEnd)
      return () => {
        el.removeEventListener('touchstart', onStart)
        el.removeEventListener('touchmove', onMove)
        el.removeEventListener('touchend', onEnd)
        el.removeEventListener('touchcancel', onEnd)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settle],
  )

  // Mouse (narrow desktop window): drag by the head strip only, the content keeps normal selection/scrolling.
  const start = useRef<{ y: number; h: number } | null>(null)
  const handleHandlers = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.pointerType !== 'mouse' || (e.target as Element).closest('button')) return
      e.currentTarget.setPointerCapture(e.pointerId)
      start.current = { y: e.clientY, h: restingHeight }
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      if (start.current) setDrag(clamp(start.current.h + start.current.y - e.clientY))
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const st = start.current
      start.current = null
      if (!st) return
      setPos(settle(clamp(st.h + st.y - e.clientY), 0))
      setDrag(null)
    },
  }

  return { pos, setPos, height: drag ?? restingHeight, restingHeight, dragging: drag !== null, bind, handleHandlers }
}
