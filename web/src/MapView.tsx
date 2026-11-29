import { useEffect, useRef, useState } from 'react'
import { Map as MLMap, Marker, NavigationControl, setWorkerUrl, type GeoJSONSource, type MapLayerMouseEvent, type MapMouseEvent } from 'maplibre-gl'
import type { Feature, FeatureCollection } from 'geojson'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre v6 resolves its worker relative to its own module, which bundlers break; let Vite bundle and serve it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { LatLon, Site } from './types'
import type { Ranked } from './pricing'

setWorkerUrl(workerUrl)

const STYLE = 'https://tiles.openfreemap.org/styles/positron'

interface Props {
  sites: Site[]
  ranked: Ranked[]
  origin: LatLon
  radiusKm: number
  selectedId?: string
  recenter: number // bump to fly to origin
  onSelect: (id: string) => void
  onOrigin: (p: LatLon) => void
}

/** Marker class: 0 = top 3, 1 = top 10, 2 = ranked, 3 = no price for user / out of radius. */
function toGeoJSON(sites: Site[], ranked: Ranked[], selectedId?: string): FeatureCollection {
  const rank = new Map(ranked.map((r, i) => [r.site.id, i]))
  return {
    type: 'FeatureCollection',
    features: sites.map((s) => {
      const i = rank.get(s.id)
      const cls = i === undefined ? 3 : i < 3 ? 0 : i < 10 ? 1 : 2
      return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
        properties: { id: s.id, cls, dc: s.conns.some((c) => c.k === 'DC') ? 1 : 0, sel: s.id === selectedId ? 1 : 0 },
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

export function MapView({ sites, ranked, origin, radiusKm, selectedId, recenter, onSelect, onOrigin }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<MLMap | null>(null)
  const [loaded, setLoaded] = useState(false)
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
      m.addLayer({ id: 'radius-fill', type: 'fill', source: 'radius', paint: { 'fill-color': '#2563eb', 'fill-opacity': 0.04 } })
      m.addLayer({ id: 'radius-line', type: 'line', source: 'radius', paint: { 'line-color': '#2563eb', 'line-opacity': 0.35, 'line-dasharray': [2, 2] } })

      m.addSource('sites', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({
        id: 'sites',
        type: 'circle',
        source: 'sites',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, ['match', ['get', 'cls'], 0, 5, 1, 4, 2, 3, 2], 14, ['match', ['get', 'cls'], 0, 11, 1, 9, 2, 7, 5]],
          'circle-color': ['match', ['get', 'cls'], 0, '#16a34a', 1, '#65a30d', 2, '#ca8a04', '#9ca3af'],
          'circle-opacity': ['match', ['get', 'cls'], 3, 0.55, 0.95],
          'circle-stroke-width': ['case', ['==', ['get', 'sel'], 1], 3, ['==', ['get', 'dc'], 1], 1.5, 0.5],
          'circle-stroke-color': ['case', ['==', ['get', 'sel'], 1], '#1d4ed8', '#ffffff'],
        },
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

  useEffect(() => {
    const s = sites.find((x) => x.id === selectedId)
    if (s && map.current && !map.current.getBounds().contains([s.lon, s.lat])) {
      map.current.easeTo({ center: [s.lon, s.lat] })
    }
  }, [selectedId, sites])

  return <div ref={el} className="map" />
}
