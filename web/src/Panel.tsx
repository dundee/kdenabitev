import { useEffect, useRef, type ReactNode } from 'react'
import type { Connector, ConnType, Plan, Settings, Site, Tariffs } from './types'
import {
  connAllowed,
  daySchedule,
  extras,
  fmtHM,
  fmtKwh,
  ownsPlan,
  ruleFor,
  siteTitle,
  type LocalTime,
  type Ranked,
} from './pricing'

const CONN_LABEL: Record<ConnType, string> = {
  ccs: 'CCS',
  chademo: 'CHAdeMO',
  type2: 'Type 2',
  type1: 'Type 1',
  tesla: 'Tesla',
  schuko: 'Schuko',
  other: 'jiný',
}
const POWER_STEPS = [
  { kw: 0, label: 'Vše' },
  { kw: 22, label: '22+' },
  { kw: 50, label: '50+' },
  { kw: 100, label: '100+' },
  { kw: 150, label: '150+' },
]

const connLabel = (c: Connector) => `${CONN_LABEL[c.t]} ${c.kw ? `${c.kw} kW` : `${c.k}`}`

function Unverified({ plan }: { plan: Plan }) {
  return plan.checked ? null : (
    <span className="badge warn" title="Cena zatím nebyla ověřena proti oficiálnímu ceníku">
      neověřeno
    </span>
  )
}

// ---------------------------------------------------------------- filters

/** Value for <input type="datetime-local"> in the browser's local time. */
const toInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export function Filters({
  s,
  set,
  when,
  setWhen,
  now,
}: {
  s: Settings
  set: (p: Partial<Settings>) => void
  when: Date | null
  setWhen: (d: Date | null) => void
  now: Date
}) {
  return (
    <div className="filters">
      <div className="row">
        <span className="lbl">Kdy</span>
        <div className="seg">
          <button className={when === null ? 'on' : ''} onClick={() => setWhen(null)}>
            Teď
          </button>
          <button className={when !== null ? 'on' : ''} onClick={() => setWhen(when ?? now)}>
            Jindy
          </button>
        </div>
        {when !== null && (
          <input
            type="datetime-local"
            value={toInput(when)}
            onChange={(e) => e.target.value && setWhen(new Date(e.target.value))}
          />
        )}
      </div>
      <div className="row">
        <span className="lbl">kW</span>
        <div className="seg">
          {POWER_STEPS.map((p) => (
            <button key={p.kw} className={s.minKw === p.kw ? 'on' : ''} onClick={() => set({ minKw: p.kw })}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <div className="row">
        <span className="lbl">Okruh</span>
        <input
          type="range"
          min={2}
          max={300}
          value={s.radiusKm}
          onChange={(e) => set({ radiusKm: Number(e.target.value) })}
        />
        <span>{s.radiusKm} km</span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- results

export function Results({
  ranked,
  s,
  t,
  selectedId,
  onSelect,
}: {
  ranked: Ranked[]
  s: Settings
  t: LocalTime
  selectedId?: string
  onSelect: (id: string) => void
}) {
  const list = useRef<HTMLOListElement>(null)
  // Bring the selected station into view (e.g. after clicking it on the map), without jumping if visible.
  useEffect(() => {
    if (selectedId)
      list.current
        ?.querySelector(`[data-id="${CSS.escape(selectedId)}"]`)
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selectedId])
  const missing = selectedId && !ranked.some((r) => r.site.id === selectedId)
  const note = missing && (
    <p className="note small">
      Vybraná stanice není v seznamu – je mimo okruh nebo pro ni s vašimi kartami neznáme cenu.
    </p>
  )
  if (!ranked.length)
    return (
      <>
        {note}
        <p className="empty">
          V okruhu {s.radiusKm} km není nabíječka, kterou umíte zaplatit. Zvětšete okruh, snižte požadovaný výkon nebo
          přidejte registrace v Nastavení.
        </p>
      </>
    )
  return (
    <>
      {note}
      <ol className="results" ref={list}>
        {ranked.map((r) => {
          const ex = extras(r.best.rule)
          return (
            <li
              key={r.site.id}
              data-id={r.site.id}
              className={r.site.id === selectedId ? 'sel' : ''}
              onClick={() => onSelect(r.site.id)}
            >
              <div className="price">
                <b>{fmtKwh(r.best.rule.kwh)}</b>
                <span>Kč/kWh</span>
              </div>
              <div className="grow">
                <div className="title">{siteTitle(r.site)}</div>
                <div className="sub">
                  {connLabel(r.best.conn)} · {r.site.opName ?? 'Neznámý provozovatel'} · {r.distKm.toFixed(1)} km
                </div>
                <div className="sub">
                  {r.best.plan.provider} – {r.best.plan.name} <Unverified plan={r.best.plan} />
                  {daySchedule(r.best.plan, r.site, r.best.conn, t.day).filter((x) => x.kwh !== undefined).length >
                    1 && <span className="badge">mění se během dne</span>}
                  {ex.map((e) => (
                    <span key={e} className="badge">
                      {e}
                    </span>
                  ))}
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    </>
  )
}

// ---------------------------------------------------------------- detail

function Schedule({ plan, site, conn, t }: { plan: Plan; site: Site; conn: Connector; t: LocalTime }) {
  const segs = daySchedule(plan, site, conn, t.day).filter((x) => x.kwh !== undefined)
  if (segs.length <= 1) return null
  return (
    <div className="sched">
      {segs.map((x) => (
        <span key={x.from} className={t.minute >= x.from && t.minute < x.to ? 'cur' : ''}>
          {fmtHM(x.from)}–{fmtHM(x.to)} <b>{fmtKwh(x.kwh!)}</b>
        </span>
      ))}
    </div>
  )
}

export function Detail({
  site,
  tariffs,
  s,
  t,
  onClose,
}: {
  site: Site
  tariffs: Tariffs
  s: Settings
  t: LocalTime
  onClose: () => void
}) {
  const allowed = site.conns.filter((c) => connAllowed(c, s))
  const conns = allowed.length ? allowed : site.conns
  // Cheapest owned price over the shown connectors, to spot better plans the user doesn't have.
  const priced = conns.flatMap((c) =>
    tariffs.plans.flatMap((p) => {
      const r = ruleFor(p, site, c, t)
      return r ? [{ c, p, r }] : []
    }),
  )
  const bestMine = Math.min(...priced.filter((x) => ownsPlan(x.p, s)).map((x) => x.r.kwh))
  const better = priced
    .filter((x) => !ownsPlan(x.p, s) && x.r.kwh < bestMine - 0.2)
    .sort((a, b) => a.r.kwh - b.r.kwh)[0]

  return (
    <div className="detail">
      <div className="dhead">
        <h2>{siteTitle(site)}</h2>
        <button className="close" onClick={onClose} title="Zavřít detail" aria-label="Zavřít detail">
          ✕
        </button>
      </div>
      <p className="sub">
        {site.opName ?? 'Neznámý provozovatel'}
        {site.hours && ` · ${site.hours}`} · {site.points} nabíjecí{site.points === 1 ? ' bod' : 'ch bodů'}
      </p>
      <p className="sub">
        {[site.addr, site.city].filter(Boolean).join(', ')}{' '}
        <a
          href={`https://www.google.com/maps/dir/?api=1&destination=${site.lat},${site.lon}`}
          target="_blank"
          rel="noreferrer"
        >
          navigovat
        </a>
      </p>
      <div className="chips">
        {site.conns.map((c, i) => (
          <span key={i} className={`chip ${c.k} ${connAllowed(c, s) ? '' : 'off'}`}>
            {c.n}× {connLabel(c)}
            {c.k === 'AC' && !c.cable ? ' (vlastní kabel)' : ''}
          </span>
        ))}
      </div>
      {!allowed.length && <p className="note">Žádný konektor neodpovídá vašemu filtru, zobrazuji všechny.</p>}
      {!site.op && <p className="note">Provozovatele se nepodařilo přiřadit k tarifům, cenu neznáme.</p>}

      {better && (
        <p className="tip">
          💡 S plánem{' '}
          <b>
            {better.p.provider} – {better.p.name}
          </b>{' '}
          byste tu teď platili {fmtKwh(better.r.kwh)} Kč/kWh
          {Number.isFinite(bestMine) ? ` místo ${fmtKwh(bestMine)}` : ''}.
          {better.p.requires && <span className="muted"> (podmínka: {better.p.requires})</span>}
        </p>
      )}

      {conns.map((c, i) => {
        const rows = tariffs.plans
          .map((p) => ({ p, r: ruleFor(p, site, c, t) }))
          .filter((x) => x.r)
          .sort((a, b) => Number(ownsPlan(b.p, s)) - Number(ownsPlan(a.p, s)) || a.r!.kwh - b.r!.kwh)
        if (!rows.length) return null
        return (
          <section key={i} className="conn">
            <h3>{connLabel(c)}</h3>
            <table className="prices">
              <tbody>
                {rows.map(({ p, r }) => {
                  const mine = ownsPlan(p, s)
                  return (
                    <tr key={p.id} className={mine ? '' : 'notmine'}>
                      <td>
                        {p.provider} – {p.name} <Unverified plan={p} />
                        {!mine && <span className="badge">nemáte</span>}
                        {p.monthlyFee ? <span className="badge">{p.monthlyFee} Kč/měs</span> : null}
                        {extras(r!).map((e) => (
                          <span key={e} className="badge">
                            {e}
                          </span>
                        ))}
                        <Schedule plan={p} site={site} conn={c} t={t} />
                      </td>
                      <td className="num">
                        <b>{fmtKwh(r!.kwh)}</b>
                        <div className="muted">Kč/kWh</div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>
        )
      })}

      <p className="muted small">
        Zdroj: {site.src.map((x) => (x === 'mpo' ? 'MPO' : 'OpenStreetMap')).join(' + ')}
        {site.osm && (
          <>
            {' · '}
            <a href={`https://www.openstreetmap.org/${site.osm}`} target="_blank" rel="noreferrer">
              upravit v OSM
            </a>
          </>
        )}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------- settings

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  )
}

export function SettingsView({
  s,
  set,
  tariffs,
}: {
  s: Settings
  set: (p: Partial<Settings>) => void
  tariffs: Tariffs
}) {
  const byProvider = new Map<string, Plan[]>()
  for (const p of tariffs.plans) {
    if (p.kind === 'adhoc') continue
    byProvider.set(p.provider, [...(byProvider.get(p.provider) ?? []), p])
  }
  const toggle = (id: string, on: boolean) => set({ plans: on ? [...s.plans, id] : s.plans.filter((x) => x !== id) })
  const toggleConn = (t: ConnType, on: boolean) =>
    set({ connectors: on ? [...s.connectors, t] : s.connectors.filter((x) => x !== t) })

  return (
    <div className="settings">
      <Section title="Konektory, které můžu použít">
        <div className="row">
          {(['ccs', 'type2', 'chademo', 'tesla', 'type1'] as ConnType[]).map((t) => (
            <label key={t} className="check">
              <input
                type="checkbox"
                checked={s.connectors.includes(t)}
                onChange={(e) => toggleConn(t, e.target.checked)}
              />
              {CONN_LABEL[t]}
            </label>
          ))}
        </div>
      </Section>

      <Section title="Moje registrace a tarify">
        <label className="check">
          <input type="checkbox" checked={s.allowAdhoc} onChange={(e) => set({ allowAdhoc: e.target.checked })} />
          Počítat i s platbou bez registrace (karta / web na místě)
        </label>
        {[...byProvider].map(([provider, plans]) => (
          <div key={provider} className="provider">
            <div className="pname">{provider}</div>
            {plans.map((p) => (
              <label key={p.id} className="check top">
                <input
                  type="checkbox"
                  checked={s.plans.includes(p.id)}
                  onChange={(e) => toggle(p.id, e.target.checked)}
                />
                <span>
                  {p.name}
                  {p.monthlyFee ? <span className="badge">{p.monthlyFee} Kč/měs</span> : null}
                  <Unverified plan={p} />
                  {p.requires && <span className="req">podmínka: {p.requires}</span>}
                </span>
              </label>
            ))}
          </div>
        ))}
        <p className="muted small">Roamingové karty záměrně nezahrnujeme. Tarify aktualizovány {tariffs.updated}.</p>
      </Section>
    </div>
  )
}
