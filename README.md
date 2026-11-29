# Kde nabít

Mapa veřejných nabíječek pro elektromobily v ČR, která doporučí, **kde se vám vyplatí nabít**:
podle vašeho auta, vašich registrací a karet a podle toho, jestli chcete nabít co nejlevněji, nejrychleji nebo vyváženě.

## Struktura

| Složka | Co obsahuje |
|---|---|
| `pipeline/` | Go: stáhne data, sloučí je a vygeneruje `web/public/data/*.json` |
| `data/tariffs.yaml` | **ručně spravované ceníky** (provozovatelé, plány, ceny) |
| `web/` | React + TypeScript + MapLibre (Vite); všechno se počítá v prohlížeči, backend není potřeba |
| `.github/workflows/update-data.yml` | aktualizace dat (Po/St/Pá) |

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

- Pro každý konektor, který vaše auto umí, a pro každý plán, který máte (případně i ad-hoc platbu), se najde první
  odpovídající pravidlo v `tariffs.yaml`.
- Délka nabíjení se počítá z jednoduché nabíjecí křivky (do 50 % plný výkon, pak lineární pokles na 30 %),
  omezené výkonem stanice. Ztráty se počítají 10 % u AC a 5 % u DC.
- Skóre = cena nabití + cena energie na dojezd + (čas nabíjení + čas jízdy) × hodnota času.
  Režim „nejlevněji“ ignoruje čas, „nejrychleji“ cenu, „vyváženě“ používá vaši hodnotu hodiny.
- Měsíční poplatky předplatného se nezapočítávají; bere se, že je už platíte.

## Přidání provozovatele nebo tarifu

1. `go run . -offline -stats` vypíše nejčastější nenamapované provozovatele (včetně CPO ID z MPO).
2. Přidejte je do `operators` (regex `match`, např. `'^TNM\|'` pro CPO ID).
3. Přidejte nebo upravte `plans`. Pipeline soubor validuje (neznámé operátory, duplicitní ID, překlepy v klíčích).
