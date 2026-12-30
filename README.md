# Városi útikönyv

Mobilra tervezett, telepíthető (PWA) utazástervező és digitális útikönyv a világ bármely városához. Magyar felület, nyílt és ellenőrizhető források, beégetett mintaváros nélkül.

Élő változat: https://varosi-utikonyv.vercel.app

## Mit tud

- Városkereső automatikus kiegészítéssel, mentett városok, utazási dátumok
- Városismertető, nevezetességek, gasztronómia, helyi különlegességek, üzletek, programok, közlekedés
- Kártya, táblázat és térkép nézet kereséssel, szűréssel, rendezéssel
- Térkép csoportosított jelölőkkel, szállás megadása címmel vagy térképen
- Útvonal gyalog, tömegközlekedéssel (vonalszám, megállók, átszállás), kerékpárral, autóval, több megállóval
- Kedvencek, napokra bontott útiterv húzással, sorrend-optimalizálás, nyitvatartás-figyelés, költségek, nyomtatás vagy PDF
- Statisztikák, turistakártya-számoló, offline használat a már megnyitott városokhoz

Hiányzó adat helyén mindig „Nincs adat” áll. Az app nem talál ki helyet, árat, értékelést vagy linket.

## Indítás a saját gépeden

Node.js 24 kell hozzá.

```bash
git clone https://github.com/kdkovcs/varosi-utikonyv.git
cd varosi-utikonyv
npm install
cp .env.example .env.local   # nem kötelező, minden kulcs elhagyható
npm run dev                  # http://localhost:5173
```

A Vite fejlesztői szerver a `.env.local` tartalmát nem adja át a szerveroldali kódnak. Ha változót is használsz, így indítsd: `node --env-file=.env.local node_modules/vite/bin/vite.js`.

Ellenőrzés: `npm run typecheck`, `npm test`, `npm run build`.

## Közzététel a Vercelen

1. A Vercelben: Add New, Project, majd a GitHub-repó kiválasztása. A beállításokat a `vercel.json` tartalmazza.
2. Settings, Environment Variables: legyen bekapcsolva az „Automatically expose System Environment Variables”. Ebből tudja az app a saját webcímét, amellyel a külső szolgáltatásoknál azonosítja magát.
3. Deploy. Ezután minden `main` ágra küldött módosítás magától élesedik, a többi ág előnézeti címet kap.

## Beállítások

| Változó | Mire való | Kötelező |
| --- | --- | --- |
| `APP_CONTACT` | Webcím, amellyel az app azonosítja magát. Vercelen elhagyható. Nélküle a járattervező nem indul. | nem |
| `AI_GATEWAY_API_KEY` | Magyar szövegek készítése a forrásszövegből. Vercelen kulcs nélkül is megy, ha a fiókhoz bankkártya van rendelve. | nem |
| `AI_MODEL` | Másik nyelvi modell választása | nem |
| `AI_DISABLED=1` | Magyar szövegkészítés kikapcsolása | nem |
| `VIATOR_API_KEY` | Foglalható programok árral, értékeléssel | nem |
| `GOOGLE_MAPS_API_KEY` | Google-értékelés egy helyhez, gombnyomásra | nem |
| `OVERPASS_URLS`, `VALHALLA_URL` | Saját térképadat- vagy útvonalszerver | nem |
| `TRANSIT_DISABLED=1` | Járattervező kikapcsolása | nem |

A kulcsok csak a szerveren élnek, a böngészőbe nem jutnak el. Kulcsot soha ne tegyél a repóba. A `.env*` fájlokat a git figyelmen kívül hagyja, a `.env.example` kivételével.

### Magyar szövegek

Állapot: a kód kész, a Vercel a fiókhoz rendelt bankkártyát kér, mielőtt a havi 5 dolláros ingyenes keretet használni engedi. A Vercel AI Gateway oldalán az „Add credit card” gomb után újratelepítés nélkül működik. Addig a magyar Wikipédia-szócikkek magyarul, a többi leírás eredeti nyelven jelenik meg, „Fordítás magyarra” lehetőséggel.

### Viator

Partnerfiók kell (partnerresources.viator.com), Basic Access szinttel. A kapott kulcs `VIATOR_API_KEY` néven kerül a Vercel beállításai közé. Kulcs híján ez a rész nincs élőben kipróbálva.

### Google-értékelés

Google Cloud-projekt, bekapcsolt számlázás és Places API (New) kell. A keresés havi 1000 kérésig ingyenes, fölötte 1000 kérésenként 35 dollár. Az EGT-ben a Google-tartalom nem jeleníthető meg térképpel együtt, ezért az app a térképtől külön, kérésre mutatja, és nem tárolja. Kulcs híján ez a rész sincs élőben kipróbálva.

## Adatforrások és korlátok

| Forrás | Mire | Korlát |
| --- | --- | --- |
| Wikidata, Wikipédia, Wikimedia Commons | városok, ismertetők, képek | kíméletes használat, azonosított kérések |
| Wikivoyage (angol) | árak, nyitvatartás, programok, jegyek | a szerkesztők frissítik, ár elavulhat; a dátum látszik |
| OpenStreetMap, Overpass | helyek, nyitvatartás, vonalak | önkéntes szerverek, több tartalékkal |
| OpenFreeMap | térkép | nincs rendelkezésre állási garancia |
| Photon, tartaléka a Nominatim | szálláscím keresése | csak elküldött keresésnél, másodpercenként legfeljebb egy |
| Valhalla (FOSSGIS) | gyalog, kerékpár, autó | másodpercenként egy kérés |
| Transitous | tömegközlekedés | csak nyílt forrású, nem kereskedelmi app; kb. 720 tervezés naponta; csak ott, ahol van nyílt menetrend |

- Értékelésre nincs nyílt forrás. Google-kulcs nélkül az app a Google Térkép véleményeire mutató keresőlinket ad.
- Turistakártyák tartalmára és árára sincs. A számolóba a kártya hivatalos oldaláról kell beírni az adatokat.
- Az app nem kereskedelmi célú. Üzleti használathoz saját útvonal- és térképadat-szerver, valamint fizetős Vercel-csomag kell.

## Felépítés

```
api/index.ts    egyetlen szerverfüggvény, a server/router.ts-t hívja
server/         adatgyűjtés forrásonként, összefésülés, gyorsítótár
shared/types.ts adatmodell
src/            React felület
public/sw.js    offline működés
tests/          egységtesztek
```

Frissítés: a városadat a szerver gyorsítótárában és a készüléken egy hétig friss. A „Frissítés” gomb azonnal újra lekéri. A kedvencek és az útiterv csak az adott készüléken, a böngészőben tárolódnak.

## Licenc

A kód MIT licencű. Az adatokra a források licence érvényes (OpenStreetMap: ODbL, Wikipédia és Wikivoyage: CC BY-SA, képek: a képnél jelzett licenc).
