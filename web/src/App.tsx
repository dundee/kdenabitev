import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { LatLon, Settings, StationsFile, Tariffs } from './types'
import { isFirstRun, loadSettings, markOnboarded, saveSettings } from './settings'
import { haversineKm, localTime, rankSites } from './pricing'
import { MapView, type Insets } from './MapView'
import { Detail, Results, SettingsView } from './Panel'
import { FilterChips, Filters } from './Filters'
import { loadOrigin, saveOrigin, shouldAutoLocate, useInstall } from './pwa'
import { SHEET_HIDDEN, useSheet, useWide, type SheetPos } from './hooks'

const PRAGUE: LatLon = { lat: 50.0755, lon: 14.4378 }
const DETAIL_W = 400 // keep in sync with .detailpane width in index.css
const CHIPS_H = 56 // filter chips over the map on phones
/** While following, ignore position updates closer than this to the last one (GPS jitter), in km. */
const FOLLOW_MIN_MOVE_KM = 0.03

/** Fetches a JSON data file, rejecting HTTP errors and responses of an unexpected shape. */
async function getJSON<T>(url: string, valid: (x: T) => boolean): Promise<T> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`)
  const x = (await r.json()) as T
  if (!x || !valid(x)) throw new Error(`${url}: neplatný formát dat`)
  return x
}
const loadStations = () =>
  getJSON<StationsFile>('data/stations.json', (x) => Array.isArray(x.sites) && typeof x.meta === 'object')
const loadTariffs = () =>
  getJSON<Tariffs>('data/tariffs.json', (x) => Array.isArray(x.plans) && Array.isArray(x.operators))

export default function App() {
  const [stations, setStations] = useState<StationsFile>()
  const [tariffs, setTariffs] = useState<Tariffs>()
  // Stations and tariffs load independently, so one failing doesn't discard the other.
  const [errors, setErrors] = useState<{ stations?: string; tariffs?: string }>({})
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [firstRun, setFirstRun] = useState(isFirstRun)
  const settingsDirty = useRef(false)
  const [origin, setOrigin] = useState<LatLon>(() => loadOrigin(PRAGUE))
  const [recenter, setRecenter] = useState(0)
  // Following the user's position: the origin and the map move along as they drive, until they
  // move the map or the origin themselves.
  const [following, setFollowing] = useState(false)
  const [selectedId, setSelectedId] = useState<string>()
  // On the very first visit ever, show the config page first so the user can set up connectors and cards.
  const [settingsOpen, setSettingsOpen] = useState(firstRun)
  const [when, setWhen] = useState<Date | null>(null) // null = now
  const [now, setNow] = useState(() => new Date())
  const [iosHelp, setIosHelp] = useState(false)
  const install = useInstall()
  const wide = useWide()
  const sheet = useSheet()
  // Sheet position before it was lifted automatically to show a detail; restored when the detail closes.
  const liftedFrom = useRef<SheetPos | null>(null)

  const loadData = (which: { stations?: boolean; tariffs?: boolean }) => {
    const track = <T,>(key: 'stations' | 'tariffs', p: Promise<T>, set: (v: T) => void) => {
      setErrors((e) => ({ ...e, [key]: undefined }))
      p.then(set).catch((err) => setErrors((e) => ({ ...e, [key]: String(err) })))
    }
    if (which.stations) track('stations', loadStations(), setStations)
    if (which.tariffs) track('tariffs', loadTariffs(), setTariffs)
  }
  useEffect(() => loadData({ stations: true, tariffs: true }), [])
  const error = errors.stations ?? errors.tariffs

  // Keep "now" fresh so time-of-day prices switch over without reload.
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (settingsDirty.current) saveSettings(settings)
  }, [settings])
  useEffect(() => saveOrigin(origin), [origin])

  const finishFirstRun = () => {
    markOnboarded()
    setFirstRun(false)
  }

  // An open overlay (station detail or settings) gets its own history entry, so the system back
  // gesture (Android) closes it instead of leaving the app.
  useEffect(() => {
    if (settingsOpen && history.state?.kdenabit !== 'overlay') history.pushState({ kdenabit: 'overlay' }, '')
    const onPop = () => {
      setSelectedId(undefined)
      setSettingsOpen(false)
      finishFirstRun()
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const closeOverlay = () => {
    if (history.state?.kdenabit === 'overlay')
      history.back() // popstate clears both and finishes onboarding
    else {
      setSelectedId(undefined)
      setSettingsOpen(false)
      finishFirstRun()
    }
  }
  const pushOverlay = () => {
    if (!selectedId && !settingsOpen) history.pushState({ kdenabit: 'overlay' }, '')
  }
  const openSettings = () => {
    pushOverlay()
    setSelectedId(undefined)
    setSettingsOpen(true)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeOverlay()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const set = (p: Partial<Settings>) => {
    settingsDirty.current = true
    setSettings((s) => ({ ...s, ...p }))
  }
  const t = useMemo(() => localTime(when ?? now), [when, now])

  const ranked = useMemo(
    () => (stations && tariffs ? rankSites(stations.sites, tariffs, settings, origin, t) : []),
    [stations, tariffs, settings, origin, t],
  )

  // A quick (possibly cached) fix first, then precise updates from the watch below.
  const locate = (quiet = false) => {
    if (!navigator.geolocation) return
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setOrigin({ lat: p.coords.latitude, lon: p.coords.longitude })
        setRecenter((n) => n + 1)
        setFollowing(true)
      },
      () => quiet || alert('Polohu se nepodařilo zjistit.'),
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 5 * 60_000 },
    )
  }

  useEffect(() => {
    if (!following) return
    let last: LatLon | undefined
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const pos = { lat: p.coords.latitude, lon: p.coords.longitude }
        if (last && haversineKm(last, pos) < FOLLOW_MIN_MOVE_KM) return
        last = pos
        setOrigin(pos)
      },
      // Lost signal (tunnel) and timeouts are transient; only a revoked permission ends following.
      (err) => err.code === err.PERMISSION_DENIED && setFollowing(false),
      { enableHighAccuracy: true, timeout: 30_000, maximumAge: 10_000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [following])

  // The user picked the origin by hand: stop overwriting it with their position.
  const pickOrigin = (p: LatLon) => {
    setFollowing(false)
    setOrigin(p)
  }

  useEffect(() => {
    if (firstRun) return
    shouldAutoLocate().then((ok) => ok && locate(true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstRun])

  // On phones, a selected station needs room: lift a collapsed sheet to half height.
  const select = (id: string | undefined) => {
    if (id) pushOverlay()
    setSettingsOpen(false)
    if (firstRun) finishFirstRun()
    setSelectedId(id)
    if (id && !wide && sheet.pos === 'hidden') {
      liftedFrom.current = sheet.pos
      sheet.setPos('half')
    }
  }

  const selected = stations?.sites.find((s) => s.id === selectedId)

  // Detail closed (back button, back gesture, Esc): put an auto-lifted sheet back where it was,
  // unless the user moved it meanwhile.
  useEffect(() => {
    if (selectedId || !liftedFrom.current) return
    if (sheet.pos === 'half') sheet.setPos(liftedFrom.current)
    liftedFrom.current = null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  // Map area hidden behind panels. On phones the map ends above the collapsed (or hidden) sheet so
  // its attribution stays visible; anything the sheet covers beyond that counts as inset.
  const mapBottom = SHEET_HIDDEN
  const insets: Insets = wide
    ? { top: 0, right: 0, bottom: 0, left: selected || (settingsOpen && !firstRun) ? DETAIL_W : 0 }
    : { top: CHIPS_H, right: 0, bottom: Math.max(0, sheet.restingHeight - mapBottom), left: 0 }

  const filterProps = { s: settings, set, when, setWhen, now }
  const handle = !wide && <div className="handle" data-sheet-handle {...sheet.handleHandlers} aria-hidden />
  const installButton = install.mode && (
    <button
      onClick={() => (install.mode === 'prompt' ? install.install() : setIosHelp((v) => !v))}
      title="Nainstalovat jako aplikaci"
    >
      📲 Instalovat
    </button>
  )

  const iosTip = iosHelp && (
    <p className="tip install-help">
      Na iPhonu klepněte v Safari na <b>Sdílet</b> (čtvereček se šipkou) a zvolte <b>Přidat na plochu</b>.{' '}
      <button className="linkbtn" onClick={() => setIosHelp(false)}>
        Zavřít
      </button>
    </p>
  )

  return (
    <div
      className={`app sheet-${sheet.pos} ${sheet.dragging ? 'dragging' : ''}`}
      style={{ '--sheet-h': `${sheet.height}px`, '--map-bottom': `${mapBottom}px` } as CSSProperties}
    >
      {!wide && <FilterChips {...filterProps} onSettings={openSettings} />}
      {!wide && (
        <button
          className={`locatebtn ${following ? 'on' : ''}`}
          onClick={() => locate()}
          title={following ? 'Mapa sleduje vaši polohu' : 'Moje poloha'}
          aria-label="Moje poloha"
          aria-pressed={following}
        >
          📍
        </button>
      )}
      <aside className="panel" ref={wide ? undefined : sheet.bind}>
        <header>
          <h1>⚡ Kde nabít</h1>
          <div className="hbtns">
            {installButton}
            <button
              className={following ? 'on' : undefined}
              onClick={() => locate()}
              title={following ? 'Mapa sleduje vaši polohu' : 'Použít moji polohu'}
              aria-pressed={following}
            >
              📍 Moje poloha
            </button>
            <button onClick={openSettings} title="Moje karty a nastavení" aria-label="Moje karty a nastavení">
              ⚙️
            </button>
          </div>
        </header>
        {wide && iosTip}
        {error && (
          <p className="note">
            {errors.stations ? 'Nepodařilo se načíst nabíječky' : 'Nepodařilo se načíst ceníky'}: {error}{' '}
            <button
              className="linkbtn"
              onClick={() => loadData({ stations: !!errors.stations, tariffs: !!errors.tariffs })}
            >
              Zkusit znovu
            </button>
          </p>
        )}
        {!stations || !tariffs ? (
          !error && <p className="empty">Načítám nabíječky…</p>
        ) : (
          <>
            <div className="sheethead" data-sheet-handle {...(wide ? {} : sheet.handleHandlers)}>
              {handle}
              <div className="listhead">
                <span>
                  Nejlevnější v okolí <span className="muted">· {ranked.length}</span>
                </span>
                {!wide && (
                  <button className="sheetbtn" onClick={() => sheet.setPos(sheet.pos === 'hidden' ? 'full' : 'hidden')}>
                    {sheet.pos === 'hidden' ? '☰ Zobrazit seznam' : '🗺 Zobrazit mapu'}
                  </button>
                )}
              </div>
            </div>
            <div className="sheetbody" data-sheet-scroll>
              {wide && <Filters {...filterProps} />}
              <p className="muted small hint">
                {wide
                  ? 'Výchozí bod přesunete tažením modrého špendlíku nebo pravým kliknutím do mapy.'
                  : 'Výchozí bod přesunete podržením prstu na mapě.'}
              </p>
              <Results ranked={ranked} s={settings} t={t} selectedId={selectedId} onSelect={select} />
              <footer className="muted small">
                {stations.meta.count} lokalit · data {new Date(stations.meta.generated).toLocaleDateString('cs-CZ')} ·{' '}
                {stations.meta.sources.join(' · ')}
                <div className="footlinks">
                  <a href="https://github.com/dundee/kdenabitev" target="_blank" rel="noreferrer">
                    Zdrojový kód na GitHubu
                  </a>
                </div>
              </footer>
            </div>
          </>
        )}
      </aside>
      {selected && tariffs && (
        <section className="detailpane" ref={wide ? undefined : sheet.bind}>
          {handle}
          <Detail key={selected.id} site={selected} tariffs={tariffs} s={settings} t={t} onClose={closeOverlay} />
        </section>
      )}
      {settingsOpen && (
        <section
          className={`detailpane settingspane ${firstRun ? 'first' : ''}`}
          role={firstRun ? 'dialog' : undefined}
          aria-modal={firstRun || undefined}
          aria-labelledby="settings-title"
          onClick={(e) => {
            if (firstRun && e.target === e.currentTarget) closeOverlay()
          }}
        >
          <div className="detail">
            <div className="dhead">
              <button className="back" onClick={closeOverlay} title="Zpět" aria-label="Zpět">
                ←
              </button>
              <h2 id="settings-title">{firstRun ? 'Vítejte v Kde nabít' : 'Moje karty a nastavení'}</h2>
              <button className="close" onClick={closeOverlay} title="Zavřít" aria-label="Zavřít">
                ✕
              </button>
            </div>
            <div className="settings-scroll">
              {firstRun && (
                <p className="tip">
                  Vyberte konektory vašeho auta a čipy nebo registrace, které máte. Podle nich vám ukážeme ceny
                  nabíjení. Vše můžete kdykoli upravit přes ⚙️.
                </p>
              )}
              {!wide && installButton && <div className="mobile-install">{installButton}</div>}
              {!wide && iosTip}
              <SettingsView
                s={settings}
                set={set}
                tariffs={tariffs}
                tariffsError={errors.tariffs}
                onRetryTariffs={() => loadData({ tariffs: true })}
              />
            </div>
            {firstRun && (
              <div className="settings-foot">
                <button className="primarybtn" onClick={closeOverlay}>
                  Hotovo – zobrazit mapu
                </button>
              </div>
            )}
          </div>
        </section>
      )}
      <MapView
        sites={stations?.sites ?? []}
        ranked={ranked}
        origin={origin}
        radiusKm={settings.radiusKm}
        selectedId={selectedId}
        recenter={recenter}
        following={following}
        insets={insets}
        onSelect={select}
        onOrigin={pickOrigin}
        onPan={() => setFollowing(false)}
      />
    </div>
  )
}
