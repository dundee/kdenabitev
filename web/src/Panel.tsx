import type { ReactNode } from 'react'
import type { ConnType, Mode, Settings, Site, Tariffs } from './types'
import { CAR_PRESETS } from './settings'
import { fmtKc, fmtMin, siteOptions, siteTitle, type Option, type Ranked } from './pricing'

const CONN_LABEL: Record<ConnType, string> = {
  ccs: 'CCS',
  chademo: 'CHAdeMO',
  type2: 'Type 2',
  type1: 'Type 1',
  tesla: 'Tesla',
  schuko: 'Schuko',
  other: 'jiný',
}
const MODES: { id: Mode; label: string }[] = [
  { id: 'cheapest', label: 'Nejlevněji' },
  { id: 'balanced', label: 'Vyváženě' },
  { id: 'fastest', label: 'Nejrychleji' },
]

const connLabel = (o: Option) =>
  `${CONN_LABEL[o.conn.t]} ${o.conn.kw ? `${o.conn.kw} kW` : `${o.conn.k} (výkon neznámý)`}`

function Unverified({ plan }: { plan: { checked?: string } }) {
  return plan.checked ? null : (
    <span className="badge warn" title="Cena zatím nebyla ověřena proti oficiálnímu ceníku">
      neověřeno
    </span>
  )
}

// ---------------------------------------------------------------- Modes / results

export function ModeBar({ s, set }: { s: Settings; set: (p: Partial<Settings>) => void }) {
  return (
    <div className="modebar">
      <div className="seg">
        {MODES.map((m) => (
          <button key={m.id} className={s.mode === m.id ? 'on' : ''} onClick={() => set({ mode: m.id })}>
            {m.label}
          </button>
        ))}
      </div>
      {s.mode === 'balanced' && (
        <label className="row small">
          Hodina mého času má hodnotu
          <input
            type="number"
            min={0}
            step={50}
            value={s.timeValue}
            onChange={(e) => set({ timeValue: Number(e.target.value) })}
          />
          Kč
        </label>
      )}
      <div className="row small">
        <label>
          Okruh {s.radiusKm} km
          <input
            type="range"
            min={2}
            max={60}
            value={s.radiusKm}
            onChange={(e) => set({ radiusKm: Number(e.target.value) })}
          />
        </label>
        <label className="check">
          <input type="checkbox" checked={s.dcOnly} onChange={(e) => set({ dcOnly: e.target.checked })} />
          jen rychlé (DC)
        </label>
      </div>
    </div>
  )
}

export function Results({
  ranked,
  s,
  onSelect,
}: {
  ranked: Ranked[]
  s: Settings
  onSelect: (id: string) => void
}) {
  if (!ranked.length)
    return (
      <p className="empty">
        V okruhu {s.radiusKm} km není nabíječka, kterou umíte zaplatit. Zvětšete okruh, přidejte registrace v
        Nastavení nebo povolte platbu bez registrace.
      </p>
    )
  return (
    <ol className="results">
      {ranked.slice(0, 30).map((r, i) => (
        <li key={r.site.id} onClick={() => onSelect(r.site.id)}>
          <span className={`rank r${i < 3 ? 0 : i < 10 ? 1 : 2}`}>{i + 1}</span>
          <div className="grow">
            <div className="title">{siteTitle(r.site)}</div>
            <div className="sub">
              {r.site.opName ?? 'Neznámý provozovatel'} · {r.distKm.toFixed(1)} km
            </div>
            <div className="sub">
              {connLabel(r.best)} · {r.best.plan.name} <Unverified plan={r.best.plan} />
            </div>
          </div>
          <div className="nums">
            <b>{fmtKc(r.best.cost)}</b>
            <span>{fmtMin(r.best.chargeMin)}</span>
            <span className="muted">{(r.best.cost / r.best.energyKwh).toFixed(1)} Kč/kWh</span>
          </div>
        </li>
      ))}
    </ol>
  )
}


// ---------------------------------------------------------------- Detail

export function Detail({
  site,
  tariffs,
  s,
  onClose,
}: {
  site: Site
  tariffs: Tariffs
  s: Settings
  onClose: () => void
}) {
  const own = new Set(s.plans)
  const isMine = (id: string, kind: string) => own.has(id) || (s.allowAdhoc && kind === 'adhoc')
  const all = siteOptions(site, tariffs.plans, s).sort((a, b) => a.cost - b.cost)
  const mine = all.filter((o) => isMine(o.plan.id, o.plan.kind))
  const bestMine = mine[0]
  const better = all.find((o) => !isMine(o.plan.id, o.plan.kind) && (!bestMine || o.cost < bestMine.cost - 5))

  return (
    <div className="detail">
      <button className="link" onClick={onClose}>
        ← zpět na seznam
      </button>
      <h2>{siteTitle(site)}</h2>
      <p className="sub">
        {site.opName ?? 'Neznámý provozovatel'}
        {site.hours && ` · ${site.hours}`} · {site.points} nabíjecí{site.points === 1 ? ' bod' : 'ch bodů'}
      </p>
      <p className="sub">
        {[site.addr, site.city].filter(Boolean).join(', ')}{' '}
        <a href={`https://www.google.com/maps/dir/?api=1&destination=${site.lat},${site.lon}`} target="_blank" rel="noreferrer">
          navigovat
        </a>
      </p>
      <div className="chips">
        {site.conns.map((c, i) => (
          <span key={i} className={`chip ${c.k}`}>
            {c.n}× {CONN_LABEL[c.t]} {c.kw ? `${c.kw} kW` : c.k}
            {c.k === 'AC' && !c.cable ? ' (vlastní kabel)' : ''}
          </span>
        ))}
      </div>

      {!site.op && <p className="note">Provozovatele se nepodařilo přiřadit k tarifům, cenu neznáme.</p>}

      <h3>
        Nabití {s.socFrom}→{s.socTo} % ({((s.car.batteryKwh * (s.socTo - s.socFrom)) / 100).toFixed(0)} kWh)
      </h3>
      {all.length === 0 ? (
        <p className="note">Pro tuto stanici a vaše auto nemáme cenu.</p>
      ) : (
        <table className="prices">
          <thead>
            <tr>
              <th>Plán</th>
              <th>Konektor</th>
              <th>Čas</th>
              <th>Cena</th>
            </tr>
          </thead>
          <tbody>
            {all.map((o, i) => {
              const m = isMine(o.plan.id, o.plan.kind)
              return (
                <tr key={i} className={m ? '' : 'notmine'}>
                  <td>
                    {o.plan.name} <Unverified plan={o.plan} />
                    {!m && <span className="badge">nemáte</span>}
                    {o.plan.monthlyFee ? <span className="badge">+{o.plan.monthlyFee} Kč/měs</span> : null}
                    {o.hasIdleFee && (
                      <span className="badge" title={`Po ${o.rule.idleAfter} min od dokončení ${o.rule.idle} Kč/min`}>
                        blokační poplatek
                      </span>
                    )}
                  </td>
                  <td>
                    {connLabel(o)}
                    <div className="muted">∅ {o.powerKw.toFixed(0)} kW{o.powerAssumed ? ' (odhad)' : ''}</div>
                  </td>
                  <td>{fmtMin(o.chargeMin)}</td>
                  <td>
                    <b>{fmtKc(o.cost)}</b>
                    <div className="muted">{(o.cost / o.energyKwh).toFixed(1)} Kč/kWh</div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {better && (
        <p className="tip">
          💡 S plánem <b>{better.plan.name}</b> byste tu zaplatili {fmtKc(better.cost)}
          {bestMine ? ` místo ${fmtKc(bestMine.cost)}` : ''}.
        </p>
      )}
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

// ---------------------------------------------------------------- Settings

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
  const custom = s.carPreset === 'custom'
  const setCar = (p: Partial<Settings['car']>) => set({ car: { ...s.car, ...p } })
  const byProvider = new Map<string, typeof tariffs.plans>()
  for (const p of tariffs.plans) {
    if (p.kind === 'adhoc') continue
    byProvider.set(p.provider, [...(byProvider.get(p.provider) ?? []), p])
  }
  const toggle = (id: string, on: boolean) =>
    set({ plans: on ? [...s.plans, id] : s.plans.filter((x) => x !== id) })

  return (
    <div className="settings">
      <Section title="Auto">
        <select
          value={s.carPreset}
          onChange={(e) => {
            const k = e.target.value
            set(k === 'custom' ? { carPreset: k } : { carPreset: k, car: CAR_PRESETS[k].car })
          }}
        >
          {Object.entries(CAR_PRESETS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
        <div className="grid3">
          <label>
            Baterie (kWh)
            <input type="number" disabled={!custom} value={s.car.batteryKwh} onChange={(e) => setCar({ batteryKwh: +e.target.value })} />
          </label>
          <label>
            Max AC (kW)
            <input type="number" disabled={!custom} value={s.car.acKw} onChange={(e) => setCar({ acKw: +e.target.value })} />
          </label>
          <label>
            Max DC (kW)
            <input type="number" disabled={!custom} value={s.car.dcKw} onChange={(e) => setCar({ dcKw: +e.target.value })} />
          </label>
        </div>
        {custom && (
          <div className="row small">
            DC konektor:
            {(['ccs', 'chademo', 'tesla'] as ConnType[]).map((t) => (
              <label key={t} className="check">
                <input
                  type="checkbox"
                  checked={s.car.connectors.includes(t)}
                  onChange={(e) =>
                    setCar({ connectors: e.target.checked ? [...s.car.connectors, t] : s.car.connectors.filter((x) => x !== t) })
                  }
                />
                {CONN_LABEL[t]}
              </label>
            ))}
          </div>
        )}
        <div className="grid2">
          <label>
            Nabíjím z (%)
            <input type="number" min={0} max={99} value={s.socFrom} onChange={(e) => set({ socFrom: Math.min(+e.target.value, s.socTo - 1) })} />
          </label>
          <label>
            na (%)
            <input type="number" min={1} max={100} value={s.socTo} onChange={(e) => set({ socTo: Math.max(+e.target.value, s.socFrom + 1) })} />
          </label>
        </div>
      </Section>

      <Section title="Moje registrace a karty">
        <label className="check">
          <input type="checkbox" checked={s.allowAdhoc} onChange={(e) => set({ allowAdhoc: e.target.checked })} />
          Počítat i s platbou bez registrace (karta / web na místě)
        </label>
        {[...byProvider].map(([provider, plans]) => (
          <div key={provider} className="provider">
            <div className="pname">{provider}</div>
            {plans.map((p) => (
              <label key={p.id} className="check">
                <input type="checkbox" checked={s.plans.includes(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} />
                {p.name}
                {p.monthlyFee ? <span className="badge">{p.monthlyFee} Kč/měs</span> : null}
                <Unverified plan={p} />
              </label>
            ))}
          </div>
        ))}
        <p className="muted small">
          Měsíční poplatky se do ceny nabití nezapočítávají – berou se jako už zaplacené. Tarify aktualizovány{' '}
          {tariffs.updated}.
        </p>
      </Section>
    </div>
  )
}
