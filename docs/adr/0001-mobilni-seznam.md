# 0001 – Ovládání seznamu a detailu na telefonu

- **Stav:** přijato
- **Datum:** 2026-12-01
- **Kód:** `useSheet` ve `web/src/hooks.ts`, rozložení ve `web/src/App.tsx` a `web/src/index.css`

## Kontext

Na telefonu je mapa přes celou obrazovku a seznam stanic (a detail stanice) je panel vysouvaný zespodu.
Původně šel panel měnit jen tahem za malý úchyt a měl náhled na dvě položky, ve kterém se už rolovalo.
Úchyt se špatně trefoval a v náhledu se pletlo rolování seznamu se změnou velikosti panelu.
Vzorem je chování aplikace Mapy.com.

## Rozhodnutí

1. **Tři polohy panelu:** schovaný, polovina, plná výška. Náhled na dvě položky zrušen.
   - *Schovaný:* pruh ~56 px s úchytem, nadpisem „Nejlevnější v okolí · N“ a tlačítkem „☰ Zobrazit seznam“.
     Mapa končí nad pruhem.
   - *Polovina:* je vidět mapa i seznam/detail. Do ní se otevírá detail stanice.
   - *Plná výška:* končí pod čipy filtrů, které zůstávají dostupné.
2. **Celý panel je úchyt.** Tah prstem kdekoli v panelu nejdřív mění jeho výšku až do plné výšky; obsah
   (seznam, detail) se roluje teprve v plné výšce. Tah dolů nejdřív doroluje obsah na začátek a teprve
   pak začne panel zmenšovat. Rozhoduje se na prvním pohybu prstu, než prohlížeč začne rolovat sám.
3. **Přichycení a švihnutí:** pomalý tah se přichytí k nejbližší poloze; švihnutí (rychlost nad ~0,4 px/ms
   za posledních ~100 ms) přeskočí na další polohu ve směru pohybu.
4. **Tlačítka:** ve vytaženém seznamu vpravo nahoře „🗺 Zobrazit mapu“ (schová panel), ve schovaném
   „☰ Zobrazit seznam“ (vytáhne na plnou výšku).
5. **Detail stanice** se ovládá stejně jako seznam; vlevo nahoře má ←. Otevírá se na polovinu
   (nebo zůstane na plné výšce, byl-li seznam vytažený). Po zavření se vrátí předchozí poloha seznamu,
   pokud s panelem uživatel mezitím nepohnul.
6. **Paměť:** aplikace se poprvé otevře se schovaným seznamem a dál si pamatuje, zda byl naposledy
   schovaný, nebo vytažený (poloviční poloha se nepamatuje).

## Důsledky

- Ovládání jednou rukou: panel jde chytit kdekoli, ne jen za úzký úchyt.
- Klepnutí na položku seznamu se od tahu odlišuje tím, že se prst nepohnul; tah panel vždy jen posouvá.
- V poloviční poloze obsah detailu nejde rolovat – je potřeba ho nejdřív vytáhnout na plnou výšku.
- Desktopové rozložení (seznam vlevo, detail jako druhý sloupec) se tím nemění.
- Myší (úzké okno na počítači) jde panel táhnout jen za horní pruh, aby fungovalo označování textu
  a rolování kolečkem.
