import { useEffect, useMemo, useState } from 'react'
import type { LatLon, Settings, StationsFile, Tariffs } from './types'
import { loadSettings, saveSettings } from './settings'
import { localTime, rankSites } from './pricing'
import { MapView } from './MapView'
import { Detail, Filters, Results, SettingsView } from './Panel'
import { loadOrigin, saveOrigin, shouldAutoLocate, useInstall } from './pwa'

const PRAGUE: LatLon = { lat: 50.0755, lon: 14.4378 }

export default function App() {
  const [stations, setStations] = useState<StationsFile>()
  const [tariffs, setTariffs] = useState<Tariffs>()
  const [error, setError] = useState<string>()
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [origin, setOrigin] = useState<LatLon>(() => loadOrigin(PRAGUE))
  const [recenter, setRecenter] = useState(0)
  const [selectedId, setSelectedId] = useState<string>()
  const [tab, setTab] = useState<'results' | 'settings'>(() => (loadSettings().plans.length ? 'results' : 'settings'))
  const [when, setWhen] = useState<Date | null>(null) // null = now
  const [now, setNow] = useState(() => new Date())
  const [iosHelp, setIosHelp] = useState(false)
  const install = useInstall()

  useEffect(() => {
    Promise.all([fetch('data/stations.json').then((r) => r.json()), fetch('data/tariffs.json').then((r) => r.json())])
      .then(([s, t]) => {
        setStations(s)
        setTariffs(t)
      })
      .catch((e) => setError(String(e)))
  }, [])

  // Keep "now" fresh so time-of-day prices switch over without reload.
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => saveSettings(settings), [settings])
  useEffect(() => saveOrigin(origin), [origin])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSelectedId(undefined)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const set = (p: Partial<Settings>) => setSettings((s) => ({ ...s, ...p }))
  const t = useMemo(() => localTime(when ?? now), [when, now])

  const ranked = useMemo(
    () => (stations && tariffs ? rankSites(stations.sites, tariffs, settings, origin, t) : []),
    [stations, tariffs, settings, origin, t],
  )

  const locate = (quiet = false) =>
    navigator.geolocation?.getCurrentPosition(
      (p) => {
        setOrigin({ lat: p.coords.latitude, lon: p.coords.longitude })
        setRecenter((n) => n + 1)
      },
      () => quiet || alert('Polohu se nepodařilo zjistit.'),
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 5 * 60_000 },
    )

  useEffect(() => {
    shouldAutoLocate().then((ok) => ok && locate(true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const selected = stations?.sites.find((s) => s.id === selectedId)

  return (
    <div className="app">
      <aside className="panel">
        <header>
          <h1>⚡ Kde nabít</h1>
          <div className="hbtns">
            {install.mode && (
              <button
                onClick={() => (install.mode === 'prompt' ? install.install() : setIosHelp((v) => !v))}
                title="Nainstalovat jako aplikaci"
              >
                📲 Instalovat
              </button>
            )}
            <button onClick={() => locate()} title="Použít moji polohu">
              📍 Moje poloha
            </button>
          </div>
        </header>
        {iosHelp && (
          <p className="tip install-help">
            Na iPhonu klepněte v Safari na <b>Sdílet</b> (čtvereček se šipkou) a zvolte <b>Přidat na plochu</b>.{' '}
            <button className="linkbtn" onClick={() => setIosHelp(false)}>
              Zavřít
            </button>
          </p>
        )}
        {error && <p className="note">Nepodařilo se načíst data: {error}</p>}
        {!stations || !tariffs ? (
          !error && <p className="empty">Načítám nabíječky…</p>
        ) : (
          <>
            <nav className="tabs">
              <button className={tab === 'results' ? 'on' : ''} onClick={() => setTab('results')}>
                Nejlevnější v okolí
              </button>
              <button className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')}>
                Moje karty
              </button>
            </nav>
            {/* Both tabs stay mounted so the list keeps its scroll position. */}
            <div hidden={tab !== 'results'}>
              <Filters s={settings} set={set} when={when} setWhen={setWhen} now={now} />
              <p className="muted small hint">
                Výchozí bod přesunete tažením modrého špendlíku nebo pravým kliknutím do mapy.
              </p>
              <Results ranked={ranked} s={settings} t={t} selectedId={selectedId} onSelect={setSelectedId} />
            </div>
            <div hidden={tab !== 'settings'}>
              <SettingsView s={settings} set={set} tariffs={tariffs} />
            </div>
            <footer className="muted small">
              {stations.meta.count} lokalit · data {new Date(stations.meta.generated).toLocaleDateString('cs-CZ')} ·{' '}
              {stations.meta.sources.join(' · ')}
            </footer>
          </>
        )}
      </aside>
      {selected && tariffs && (
        <section className="detailpane">
          <Detail
            key={selected.id}
            site={selected}
            tariffs={tariffs}
            s={settings}
            t={t}
            onClose={() => setSelectedId(undefined)}
          />
        </section>
      )}
      <MapView
        sites={stations?.sites ?? []}
        ranked={ranked}
        origin={origin}
        radiusKm={settings.radiusKm}
        selectedId={selectedId}
        recenter={recenter}
        detailOpen={!!selected}
        onSelect={setSelectedId}
        onOrigin={setOrigin}
      />
    </div>
  )
}
