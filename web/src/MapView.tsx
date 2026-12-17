import { useEffect, useRef, useState } from 'react'
import {
  Map as MLMap,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type GeoJSONSource,
  type MapLayerMouseEvent,
  type MapMouseEvent,
  type MapTouchEvent,
} from 'maplibre-gl'
import type { Feature, FeatureCollection } from 'geojson'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre v6 resolves its worker relative to its own module, which bundlers break; let Vite bundle and serve it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { LatLon, Site } from './types'
import { fmtKwh, type Ranked } from './pricing'

setWorkerUrl(workerUrl)

const STYLE = 'https://tiles.openfreemap.org/styles/positron'

export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

interface Props {
  sites: Site[]
  ranked: Ranked[]
  origin: LatLon
  radiusKm: number
  selectedId?: string
  recenter: number // bump to fly to origin
  following: boolean // keep the origin (the user's position) in view as it moves
  insets: Insets // parts of the map covered by panels (detail pane, bottom sheet, filter chips)
  onSelect: (id: string) => void
  onOrigin: (p: LatLon) => void
  onPan: () => void // the user dragged the map
}

/**
 * One clearly distinct colour per price level, starting from the cheapest; everything beyond
 * the palette shares the last colour. The cheap end is what matters, so it gets the contrast.
 */
const PALETTE = ['#047857', '#22c55e', '#a3e635', '#facc15', '#fb923c', '#ef4444', '#991b1b']
const NO_PRICE = '#9ca3af'

/** Prices within this many CZK of a level's cheapest price share the level (and colour). */
const LEVEL_TOLERANCE = 0.5

function priceScale(ranked: Ranked[]) {
  const prices = [...new Set(ranked.map((r) => r.best.rule.kwh))].sort((a, b) => a - b)
  // Each level is [min, max]; a level never spans more than LEVEL_TOLERANCE (no chaining).
  // The cheapest price always has a level of its own, so the highlight marks only the true minimum.
  const levels: [number, number][] = []
  for (const p of prices) {
    const last = levels[levels.length - 1]
    if (last && levels.length > 1 && p - last[0] <= LEVEL_TOLERANCE + 1e-9) last[1] = p
    else levels.push([p, p])
  }
  const levelOf = (kwh: number) => levels.findIndex(([lo, hi]) => kwh >= lo && kwh <= hi)
  const colorOf = (kwh: number) => PALETTE[Math.min(levelOf(kwh), PALETTE.length - 1)]
  return { levels, levelOf, colorOf }
}

const fmtLevel = ([lo, hi]: [number, number]) => (lo === hi ? fmtKwh(lo) : `${fmtKwh(lo)}–${fmtKwh(hi)}`)

function toGeoJSON(sites: Site[], ranked: Ranked[], selectedId?: string): FeatureCollection {
  const { levelOf, colorOf } = priceScale(ranked)
  const byId = new Map(ranked.map((r) => [r.site.id, r]))
  return {
    type: 'FeatureCollection',
    features: sites.map((s) => {
      const kwh = byId.get(s.id)?.best.rule.kwh
      return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
        properties: {
          id: s.id,
          priced: kwh === undefined ? 0 : 1,
          best: kwh !== undefined && levelOf(kwh) === 0 ? 1 : 0,
          color: kwh === undefined ? NO_PRICE : colorOf(kwh),
          label: kwh === undefined ? '' : fmtKwh(kwh),
          dc: s.conns.some((c) => c.k === 'DC') ? 1 : 0,
          sel: s.id === selectedId ? 1 : 0,
          // Draw cheaper markers on top.
          order: kwh === undefined ? 0 : 1000 - kwh * 10,
        },
      }
    }),
  }
}

function Legend({ ranked }: { ranked: Ranked[] }) {
  const { levels, colorOf } = priceScale(ranked)
  if (!levels.length) return null
  const last = PALETTE.length - 1
  const shown = levels.slice(0, last)
  const rest = levels.slice(last)
  return (
    <div className="legend">
      <div className="legend-title">Kč/kWh v okruhu</div>
      <div className="legend-items">
        {shown.map((lv, i) => (
          <span key={lv[0]} className={i === 0 ? 'legend-item best' : 'legend-item'}>
            <i style={{ background: colorOf(lv[0]) }} />
            {fmtLevel(lv)}
          </span>
        ))}
        {rest.length > 0 && (
          <span className="legend-item">
            <i style={{ background: PALETTE[last] }} />
            {fmtLevel([rest[0][0], rest[rest.length - 1][1]])}
          </span>
        )}
      </div>
    </div>
  )
}

function circle(origin: LatLon, km: number): Feature {
  const pts: [number, number][] = []
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * 2 * Math.PI
    pts.push([
      origin.lon + ((km / 111.32) * Math.cos(a)) / Math.cos((origin.lat * Math.PI) / 180),
      origin.lat + (km / 110.57) * Math.sin(a),
    ])
  }
  return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [pts] }, properties: {} }
}

function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2')
  } catch {
    return false
  }
}

export function MapView({
  sites,
  ranked,
  origin,
  radiusKm,
  selectedId,
  recenter,
  following,
  insets,
  onSelect,
  onOrigin,
  onPan,
}: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<MLMap | null>(null)
  const [loaded, setLoaded] = useState(false)
  // 'webgl': the browser can't render the map at all; 'style': the map style didn't load (offline, server down).
  const [failure, setFailure] = useState<'webgl' | 'style' | undefined>(() => (hasWebGL2() ? undefined : 'webgl'))
  const [attempt, setAttempt] = useState(0) // bump to rebuild the map after a failure
  const originMarker = useRef<Marker | null>(null)
  const cb = useRef({ onSelect, onOrigin, onPan })
  useEffect(() => {
    cb.current = { onSelect, onOrigin, onPan }
  })

  useEffect(() => {
    if (!hasWebGL2()) return
    let m: MLMap
    try {
      m = new MLMap({
        container: el.current!,
        style: STYLE,
        center: [origin.lon, origin.lat],
        zoom: 11,
        attributionControl: { compact: true },
      })
    } catch (e) {
      // Without WebGL2 MapLibre throws here; keep the rest of the app usable.
      console.error(e)
      queueMicrotask(() => setFailure('webgl'))
      return
    }
    map.current = m
    // Errors before the first load mean the style (or its sources) failed; later ones are single tiles.
    let ready = false
    m.on('error', (e) => {
      if (ready) return
      console.error(e.error)
      setFailure('style')
    })
    m.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    // Only user gestures fire dragstart, so this ends following without reacting to our own easeTo.
    m.on('dragstart', () => cb.current.onPan())

    originMarker.current = new Marker({ color: '#2563eb', draggable: true })
      .setLngLat([origin.lon, origin.lat])
      .addTo(m)
    originMarker.current.on('dragend', () => {
      const p = originMarker.current!.getLngLat()
      cb.current.onOrigin({ lat: p.lat, lon: p.lng })
    })

    m.on('load', () => {
      m.addSource('radius', { type: 'geojson', data: circle(origin, radiusKm) })
      m.addLayer({
        id: 'radius-fill',
        type: 'fill',
        source: 'radius',
        paint: { 'fill-color': '#2563eb', 'fill-opacity': 0.04 },
      })
      m.addLayer({
        id: 'radius-line',
        type: 'line',
        source: 'radius',
        paint: { 'line-color': '#2563eb', 'line-opacity': 0.35, 'line-dasharray': [2, 2] },
      })

      m.addSource('sites', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({
        id: 'sites',
        type: 'circle',
        source: 'sites',
        layout: { 'circle-sort-key': ['get', 'order'] },
        paint: {
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['zoom'],
            7,
            ['case', ['==', ['get', 'best'], 1], 3.75, ['==', ['get', 'priced'], 1], 4, 2],
            14,
            ['case', ['==', ['get', 'best'], 1], 7.5, ['==', ['get', 'priced'], 1], 8, 5],
          ],
          'circle-color': ['get', 'color'],
          'circle-opacity': ['case', ['==', ['get', 'priced'], 1], 1, 0.5],
          'circle-stroke-width': [
            'case',
            ['==', ['get', 'sel'], 1],
            3,
            ['==', ['get', 'best'], 1],
            2,
            ['==', ['get', 'dc'], 1],
            1.5,
            0.5,
          ],
          'circle-stroke-color': [
            'case',
            ['==', ['get', 'sel'], 1],
            '#1d4ed8',
            ['==', ['get', 'best'], 1],
            '#022c22',
            '#ffffff',
          ],
        },
      })
      m.addLayer({
        id: 'prices',
        type: 'symbol',
        source: 'sites',
        minzoom: 10,
        filter: ['all', ['!=', ['get', 'label'], ''], ['==', ['get', 'best'], 0]],
        layout: {
          'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 10, 11, 14, 12],
          'text-offset': ['interpolate', ['linear'], ['zoom'], 10, ['literal', [0, -0.9]], 14, ['literal', [0, -1.3]]],
          'symbol-sort-key': ['-', ['get', 'order']],
        },
        paint: { 'text-color': '#111827', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 },
      })
      // The cheapest price is labelled from a much lower zoom and always wins label collisions.
      m.addLayer({
        id: 'prices-best',
        type: 'symbol',
        source: 'sites',
        minzoom: 8,
        filter: ['==', ['get', 'best'], 1],
        layout: {
          'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 14,
          'text-offset': ['interpolate', ['linear'], ['zoom'], 8, ['literal', [0, -0.9]], 14, ['literal', [0, -1.4]]],
          // Placed before the regular price layer (it is above it), so it wins collisions without overlapping itself.
        },
        paint: { 'text-color': '#047857', 'text-halo-color': '#ffffff', 'text-halo-width': 2 },
      })
      m.on('click', 'sites', (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id
        if (id) cb.current.onSelect(id)
      })
      m.on('mouseenter', 'sites', () => (m.getCanvas().style.cursor = 'pointer'))
      m.on('mouseleave', 'sites', () => (m.getCanvas().style.cursor = ''))
      m.on('contextmenu', (e: MapMouseEvent) => cb.current.onOrigin({ lat: e.lngLat.lat, lon: e.lngLat.lng }))
      // Long press on touch screens moves the origin too (there is no right click on phones).
      let press: { timer: number; x: number; y: number } | null = null
      const cancel = () => {
        if (press) clearTimeout(press.timer)
        press = null
      }
      m.on('touchstart', (e: MapTouchEvent) => {
        cancel()
        if (e.points.length !== 1) return
        const { lngLat, point } = e
        press = {
          x: point.x,
          y: point.y,
          timer: window.setTimeout(() => {
            press = null
            navigator.vibrate?.(30)
            cb.current.onOrigin({ lat: lngLat.lat, lon: lngLat.lng })
          }, 600),
        }
      })
      m.on('touchmove', (e: MapTouchEvent) => {
        if (press && Math.hypot(e.point.x - press.x, e.point.y - press.y) > 10) cancel()
      })
      m.on('touchend', cancel)
      m.on('touchcancel', cancel)
      m.on('movestart', cancel)
      ready = true
      setFailure(undefined)
      setLoaded(true)
    })
    return () => {
      m.remove()
      map.current = null
      originMarker.current = null
      setLoaded(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])

  // Data updates.
  useEffect(() => {
    const m = map.current
    if (!m || !loaded) return
    ;(m.getSource('sites') as GeoJSONSource).setData(toGeoJSON(sites, ranked, selectedId))
    ;(m.getSource('radius') as GeoJSONSource).setData(circle(origin, radiusKm))
  }, [loaded, sites, ranked, selectedId, origin, radiusKm])

  useEffect(() => {
    originMarker.current?.setLngLat([origin.lon, origin.lat])
  }, [origin])

  // Follow the user's position, keeping their zoom. An open station detail keeps the camera on the station.
  useEffect(() => {
    if (following && !selectedId) map.current?.easeTo({ center: [origin.lon, origin.lat], padding: insets, duration: 800 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [following, origin])

  // Recenter on request (geolocation).
  useEffect(() => {
    if (recenter) map.current?.flyTo({ center: [origin.lon, origin.lat], zoom: 12 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenter])

  // Keep the selected station visible: reserve space for covering panels and pan to the station if needed.
  useEffect(() => {
    const m = map.current
    if (!m) return
    const padding = insets
    const s = sites.find((x) => x.id === selectedId)
    const visible = (lon: number, lat: number) => {
      const p = m.project([lon, lat])
      const c = m.getContainer()
      return (
        p.x > padding.left + 20 &&
        p.x < c.clientWidth - padding.right - 20 &&
        p.y > padding.top + 20 &&
        p.y < c.clientHeight - padding.bottom - 20
      )
    }
    if (s && !visible(s.lon, s.lat)) m.easeTo({ center: [s.lon, s.lat], padding, duration: 400 })
    else m.easeTo({ padding, duration: 300 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, sites, insets.top, insets.right, insets.bottom, insets.left])

  return (
    <div className="mapwrap">
      <div ref={el} className="map" />
      {failure ? (
        <div className="mapfail" role="alert">
          {failure === 'webgl' ? (
            <p>Mapu nelze v tomto prohlížeči zobrazit (chybí podpora WebGL). Seznam nabíječek funguje i bez ní.</p>
          ) : (
            <p>
              Mapové podklady se nepodařilo načíst.{' '}
              <button className="linkbtn" onClick={() => {
                  setFailure(undefined)
                  setAttempt((a) => a + 1)
                }}>
                Zkusit znovu
              </button>
            </p>
          )}
        </div>
      ) : (
        <Legend ranked={ranked} />
      )}
    </div>
  )
}
