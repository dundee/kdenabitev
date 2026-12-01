# Kde nabít

Mapa veřejných nabíječek pro elektromobily v ČR, která ukáže, **kde v okolí nabijete nejlevněji**:
cena za kWh podle vašich registrací a tarifů, v aktuálním (nebo zvoleném) čase, včetně časových pásem.

## Struktura

| Složka | Co obsahuje |
|---|---|
| `pipeline/` | Go: stáhne data, sloučí je a vygeneruje `web/public/data/*.json` |
| `data/tariffs.yaml` | **ručně spravované ceníky** (provozovatelé, plány, ceny) |
| `web/` | React + TypeScript + MapLibre (Vite); všechno se počítá v prohlížeči, backend není potřeba |
| `.github/workflows/update-data.yml` | aktualizace dat (Po/St/Pá), push do `main` → deploy |

## Zdroje dat

1. **MPO – Seznam veřejně přístupných dobíjecích stanic** (hlavní zdroj): GPS, provozovatel, konektory, výkony. Aktualizuje se zhruba měsíčně.
2. **OpenStreetMap** přes Overpass API: doplňuje názvy a stanice, které v MPO chybí. Licence ODbL, uvádět „© OpenStreetMap contributors“.
3. **Ceny**: `data/tariffs.yaml`, spravované ručně.

> ⚠️ Ceny v `tariffs.yaml` jsou zatím **orientační odhady, nejsou ověřené**. Každý plán je potřeba
> zkontrolovat proti oficiálnímu ceníku a doplnit `source` + `checked`. Neověřené plány má aplikace označené jako „neověřeno“.

## Spuštění

```sh
# data (stáhne MPO + OSM, ~1 min); -offline použije cache v .cache/, -stats vypíše nenamapované provozovatele
cd pipeline && go run . -stats

# web
cd web && npm install && npm run dev
```

## Jak funguje doporučení

- Jediná metrika je **cena za kWh** v daném čase (Europe/Prague). Časová pásma (`when.hours`, `when.days`)
  umožňují modelovat např. denní ceny Superchargerů nebo noční ceny.
- Pro každý konektor, který projde filtrem (typ konektoru, minimální výkon), a pro každý plán uživatele se najde
  první odpovídající pravidlo. Lokalita se hodnotí svou nejlevnější možností; při shodě vyhrává vyšší výkon a pak vzdálenost.
- Poplatky mimo cenu za kWh (za nabití, za minutu, blokační) se zobrazují jako štítky, do řazení se nezapočítávají.
- Plány s podmínkou (`requires`, např. odběr elektřiny od PRE) jsou samostatné plány.
- Roamingové karty záměrně nezahrnujeme.

## Přidání provozovatele nebo tarifu

1. `go run . -offline -stats` vypíše nejčastější nenamapované provozovatele (včetně CPO ID z MPO).
2. Přidejte je do `operators` (regex `match`, např. `'^TNM\|'` pro CPO ID).
3. Přidejte nebo upravte `plans`. Pipeline soubor validuje (neznámé operátory, duplicitní ID, překlepy v klíčích).

## Ceny Tesla Superchargerů

Ceny každého Superchargeru (podle denní doby, zvlášť pro vozy Tesla a členy a pro ostatní vozy) jsou
v `data/tesla.json`. Pipeline je při každém běhu spáruje se stanicemi podle polohy a doplní je
do plánů Tesly (`teslaPricebook` v `tariffs.yaml`). Superchargery, které v souboru nejsou, dostanou záložní cenu.

tesla.com blokuje automatické stahování, proto se aktualizuje ručně:

1. Pro každou lokalitu ulož odpověď
   `https://www.tesla.com/api/findus/get-charger-details?locationSlug=<slug>&programType=supercharger&locale=cs-CZ&isInHkMoTw=false`
   (otevřením v prohlížeči nebo přes „Copy as cURL“ z DevTools) jako `.cache/tesla/<slug>.json`.
   Slugy: `33968` (Zličín), `vestecsupercharger`, `445853` (Čestlice), `plzenczsupercharger`,
   `budweissupercharger` (Kamenný Újezd), `brnosupercharger`, `olomoucsupercharger`, `33967` (Ostrava),
   `4002705` (Hradec Králové), `lovosicesupercharger`, `humpolecsupercharger`, `33963` (Jamné).
2. `cd pipeline && go run . -tesla-import ../.cache/tesla && go run .`
3. Commitni `data/tesla.json` a vygenerovaná data.

## Mobilní aplikace (PWA)

Web je zároveň instalovatelná aplikace (`vite-plugin-pwa`, konfigurace ve `web/vite.config.ts`):

- **Android:** Chrome nabídne instalaci, případně tlačítko „Instalovat“ v hlavičce.
- **iPhone:** v Safari Sdílet → Přidat na plochu. Tlačítko v hlavičce zobrazí návod.
- **Offline:** aplikace je předem uložená v zařízení. Data stanic a ceníků se zobrazí z uložené kopie
  a na pozadí se stáhnou čerstvá. Mapové dlaždice, které uživatel viděl, se ukládají
  (max. ~1500 dlaždic ≈ 50 MB, nejstarší se mažou).
- **Poloha:** na první spuštění se aplikace zeptá; s povolením ji pak použije automaticky.
  Poslední výchozí bod si pamatuje.
- **Aktualizace:** nová verze se stáhne na pozadí a projeví se při dalším otevření.

Service worker běží jen v produkčním buildu: `npm run build && npx vite preview`.
Ikony ve `web/public/icons/` jsou vyrenderované z blesku ve `favicon.svg`.

## Deploy (Cloudflare Workers)

Web běží na Cloudflare Workers jako statické soubory bez kódu na serveru (`web/wrangler.jsonc`).
Cloudflare ho staví z GitHubu sám (Workers Builds): push do `main` jde rovnou ven a každý pull request
dostane náhled. Data aktualizuje GitHub Action (Po/St/Pá); její push do `main` spustí nový deploy.

Jednorázové nastavení v Cloudflare (Workers & Pages → Create → Import a repository → `kdenabitev`):

- Root directory: `web`
- Build command: `npm run build`
- Deploy command: `npx wrangler deploy`
- Non-production branch deploy command: `npx wrangler versions upload`

Verzi Node.js pro build určuje `web/.node-version`. Vlastní doménu lze přidat do `routes`
ve `web/wrangler.jsonc`, DNS a certifikát pak Cloudflare založí sám při deployi.

Ruční deploy z lokálu: `cd web && npm run build && npx wrangler deploy` (vyžaduje `npx wrangler login`).
