import { useEffect, useRef, useState } from 'react'
import {
  Map as MLMap,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type GeoJSONSource,
  type MapLayerMouseEvent,
  type MapMouseEvent,
} from 'maplibre-gl'
import type { Feature, FeatureCollection } from 'geojson'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre v6 resolves its worker relative to its own module, which bundlers break; let Vite bundle and serve it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { LatLon, Site } from './types'
import { fmtKwh, type Ranked } from './pricing'

setWorkerUrl(workerUrl)

const DETAIL_W = 400 // keep in sync with .detailpane width

const STYLE = 'https://tiles.openfreemap.org/styles/positron'

interface Props {
  sites: Site[]
  ranked: Ranked[]
  origin: LatLon
  radiusKm: number
  selectedId?: string
  recenter: number // bump to fly to origin
  detailOpen: boolean // detail pane covers the left edge of the map on wide screens
  onSelect: (id: string) => void
  onOrigin: (p: LatLon) => void
}

/**
 * rel = 0..1 position of the price between the cheapest and the most expensive site in the radius,
 * -1 = no price for the user or outside the radius.
 */
function toGeoJSON(sites: Site[], ranked: Ranked[], selectedId?: string): FeatureCollection {
  const prices = ranked.map((r) => r.best.rule.kwh)
  const min = Math.min(...prices)
  const span = Math.max(...prices) - min
  const byId = new Map(ranked.map((r) => [r.site.id, r]))
  return {
    type: 'FeatureCollection',
    features: sites.map((s) => {
      const r = byId.get(s.id)
      const kwh = r?.best.rule.kwh
      const rel = kwh === undefined ? -1 : span > 0 ? (kwh - min) / span : 0
      return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
        properties: {
          id: s.id,
          rel,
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

/** True when the layout is side-by-side (detail pane overlaps the map), see index.css. */
function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 761px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 761px)')
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}

export function MapView({
  sites,
  ranked,
  origin,
  radiusKm,
  selectedId,
  recenter,
  detailOpen,
  onSelect,
  onOrigin,
}: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<MLMap | null>(null)
  const [loaded, setLoaded] = useState(false)
  const wide = useWide()
  const originMarker = useRef<Marker | null>(null)
  const cb = useRef({ onSelect, onOrigin })
  useEffect(() => {
    cb.current = { onSelect, onOrigin }
  })

  useEffect(() => {
    const m = new MLMap({
      container: el.current!,
      style: STYLE,
      center: [origin.lon, origin.lat],
      zoom: 11,
      attributionControl: { compact: true },
    })
    map.current = m
    m.addControl(new NavigationControl({ showCompass: false }), 'top-right')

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
            ['case', ['<', ['get', 'rel'], 0], 2, 4],
            14,
            ['case', ['<', ['get', 'rel'], 0], 5, 9],
          ],
          'circle-color': [
            'case',
            ['<', ['get', 'rel'], 0],
            '#9ca3af',
            ['interpolate', ['linear'], ['get', 'rel'], 0, '#16a34a', 0.5, '#eab308', 1, '#dc2626'],
          ],
          'circle-opacity': ['case', ['<', ['get', 'rel'], 0], 0.55, 0.95],
          'circle-stroke-width': ['case', ['==', ['get', 'sel'], 1], 3, ['==', ['get', 'dc'], 1], 1.5, 0.5],
          'circle-stroke-color': ['case', ['==', ['get', 'sel'], 1], '#1d4ed8', '#ffffff'],
        },
      })
      m.addLayer({
        id: 'prices',
        type: 'symbol',
        source: 'sites',
        minzoom: 12,
        filter: ['!=', ['get', 'label'], ''],
        layout: {
          'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 12,
          'text-offset': [0, -1.3],
          'symbol-sort-key': ['-', ['get', 'order']],
        },
        paint: { 'text-color': '#111827', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 },
      })
      m.on('click', 'sites', (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id
        if (id) cb.current.onSelect(id)
      })
      m.on('mouseenter', 'sites', () => (m.getCanvas().style.cursor = 'pointer'))
      m.on('mouseleave', 'sites', () => (m.getCanvas().style.cursor = ''))
      m.on('contextmenu', (e: MapMouseEvent) => cb.current.onOrigin({ lat: e.lngLat.lat, lon: e.lngLat.lng }))
      setLoaded(true)
    })
    return () => m.remove()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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

  // Recenter on request (geolocation).
  useEffect(() => {
    if (recenter) map.current?.flyTo({ center: [origin.lon, origin.lat], zoom: 12 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenter])

  // Keep the selected station visible: reserve space for the detail pane and pan to the station if needed.
  useEffect(() => {
    const m = map.current
    if (!m) return
    const padding = { left: detailOpen && wide ? DETAIL_W : 0, top: 0, right: 0, bottom: 0 }
    const s = sites.find((x) => x.id === selectedId)
    const visible = (lon: number, lat: number) => {
      const p = m.project([lon, lat])
      const c = m.getContainer()
      return p.x > padding.left + 20 && p.x < c.clientWidth - 20 && p.y > 20 && p.y < c.clientHeight - 20
    }
    if (s && !visible(s.lon, s.lat)) m.easeTo({ center: [s.lon, s.lat], padding, duration: 400 })
    else m.easeTo({ padding, duration: 300 })
  }, [selectedId, sites, detailOpen, wide])

  return <div ref={el} className="map" />
}
