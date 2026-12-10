# GridMapper

GridMapper lager gridkart for festivaler, konserter, arenaer og operativt sikkerhetsarbeid. Et kartgrunnlag får tydelige koordinater og en nordpil, og kan deles i navngitte kartdeler som sikkerhetspersonell kan bruke i samme arbeidsflyt.

Se [endringsnotater, verifisering og skjermbilder](docs/operational-workflow-release.md) for oppgraderingen av kartflyten.

## Fra område til ferdig kart

1. **Finn området.** Søk etter en norsk adresse eller et stedsnavn, velg riktig treff og tegn kartutsnittet. Du kan også bruke hele visningen eller laste opp en kartfil/PDF.
2. **Tilpass rutenettet.** Velg antall ruter i bredden, farger og koordinatvisning. Kolonnene fortsetter med AA, AB osv. etter Z.
3. **Plasser kartet.** `Se kart` og visningszoom brukes for å lese og navigere. `Flytt kart`, forstørrelse og rotasjon endrer kartgrunnlagets plassering under rutenettet. Visningszoom og `Tilpass visning` endrer aldri det lagrede utsnittet.
4. **Del inn området.** Velg rader og kolonner, gi delene navn og tilpass enkeltdeler ved behov. Delingslinjene følger gridlinjene, slik at hver rute tilhører én kartdel. Delvise ruter ytterst i originalkartet beholdes.
5. **Eksporter eller del.** En kartdel lastes ned som PNG; flere valgte deler pakkes i ZIP. Innloggede brukere kan lagre kart og opprette delingslenker, med valgfri tilgangskode.

Når `Hele kartet · alle deler` er valgt, påvirker rotasjon, skalering og numerisk forskyvning alle delene og beholder deres relative tilpasninger. Velg én navngitt del for å endre bare den delen. En ny inndeling nullstiller delspesifikke plasseringer fordi delgrensene endres.

### Fortløpende koordinater mellom kartdelene

Radnumrene fortsetter fra øverste kartdel til den neste nedenfor, uten at samme gridrad deles mellom dem. Bokstavene fortsetter på samme måte mot høyre. Kartdeler ved siden av hverandre har samme radområde, men forskjellige bokstavområder; den komplette referansen, for eksempel `F6`, tilhører bare én kartdel.

Oppdelingen flyttes til nærmeste egnede gridlinjer. Delene kan derfor ha litt forskjellig bredde eller høyde. Hele originalkartet beholdes, også ekte smale ruter langs ytterkanten. Flytting og rotasjon av kartgrunnlaget endrer ikke rutenettets referanser. Editor, delingsvisning, klikk og PNG-/ZIP-eksport bruker de samme grensene.

Antall kartdeler kan ikke overstige antall gridruter i den aktuelle retningen. Hvis et eldre kart eller en større rutestørrelse gir en slik kombinasjon, vises en forklaring og oppdelingen må justeres før kartet lagres eller eksporteres.

### Nord og kartreferanser

- Kart fra adressesøket har nord opp. Pilen følger deretter kartets rotasjon, inkludert delspesifikke rotasjoner.
- For et opplastet kart kan `Nord i originalkartet` stilles inn: 0° opp, 90° høyre, 180° ned, 270° venstre.
- `Nord opp` roterer kartet etter denne innstillingen.
- Nordpilen og eventuelle N/E/S/W-opplysninger ligger i et eget retningsfelt under hver kartdel. Feltet ligger utenfor både kartflaten og koordinatene. Arbeidsflatens kompass ligger i verktøylinjen.
- Gridreferanser tilhører rutenettet. Flytting av kartgrunnlaget endrer ikke selve A1-systemet.
- Rutestørrelse i piksler/millimeter er en størrelse i kartbildet; verktøyet beregner ikke en kalibrert avstand i terrenget.

### Fargede referansekanter

Slå på `Fargede referansekanter` under **Rutenett**. Standardfargene er hvit på øvre side, rød på høyre side, svart på nedre side og grønn på venstre side. Fargene kan endres individuelt og tilbakestilles med `Bruk standardfarger`.

Kantene har egne felt utenfor koordinatene. En tynn omrisslinje gjør også hvit kant synlig på hvitt papir. Fargene følger sidene på gridkartet, uavhengig av kompassretningen og kartgrunnlagets rotasjon. Visning, deling og PNG-/ZIP-eksport bruker samme plassering.

### Kartkilder

Gatekart fra OpenStreetMap og norske adresse-/stedsnavnsøk fra Kartverket fungerer uten egen API-nøkkel. Bare kartfliser som er synlige i kartvelgeren lastes; import kopierer det viste utsnittet. Leverandør, geografiske grenser, stedsnavn og kreditering følger kartet. Kreditering tas med på eksporterte kartdeler.

Satellittalternativet vises hvis `NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN` er konfigurert. Dette er valgfritt og bruker prosjektets Mapbox-avtale.

Kilder og vilkår:

- [Kartverkets adresse-API](https://ws.geonorge.no/adresser/v1/openapi.json)
- [Kartverkets stedsnavn-API](https://api.kartverket.no/stedsnavn/v1/openapi.json)
- [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/)
- [OpenStreetMap attribution](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines)
- [Mapbox raster tiles](https://docs.mapbox.com/api/maps/raster-tiles/)

### Opplasting og store kart

Bilder og PDF-er opptil 50 MB kan importeres. Første side i PDF-en brukes, og brukeren får beskjed når dokumentet har flere sider. Bilder begrenses til 8192 piksler per side og 24 megapiksler for å holde minnebruken håndterbar. Kart som er for store for inline-lagring optimaliseres først som PNG eller WebP, og nedskaleres videre bare dersom det er nødvendig. Editor og eksport bruker det samme ferdig behandlede kartbildet.

Lagringen bruker fortsatt et innebygd bilde i PostgreSQL. Importen holder den kodede bildestrengen under fire millioner tegn, med rom til øvrige kartdata. Dette er viktig på verter som har grenser for JSON-kropp og -svar; se [Vercels dokumentasjon om payload-grenser](https://vercel.com/docs/functions/limitations#request-body-size). Eldre, større lagrede bilder kan lastes inn på nytt for optimalisering. Det kreves ingen ny objektlagringstjeneste for denne oppgraderingen.

Eksporten lager kartdelene sekvensielt og begrenser hver arbeidsflate til maksimalt 8192 piksler per side og 24 megapiksler. Dette hindrer at mange store eksportflater holdes i minnet samtidig. ZIP-filnavn får delnummer slik at like delnavn ikke overskriver hverandre.

### Deling

- Deling lagrer de siste kartinnstillingene før dialogen åpnes.
- `?slice=1`, `?slice=2` osv. åpner en bestemt kartdel med de opprinnelige delgrensene.
- En dellink velger **startvisning**, ikke et eget tilgangsnivå. Mottakeren kan også åpne andre deler av samme delte kart.
- Kodebeskyttede kart viser ikke kartbildet eller kartets navn før riktig kode er bekreftet.
- Tilgangskoder legges ikke i lenken. Endring av koden gjør tidligere tilgangscookies ugyldige.
- Visningszoom og navigering hos mottakeren endrer aldri originalkartet.

## Utvikling

Stack: Next.js 16, React 19, TypeScript, Tailwind/Radix, PostgreSQL og Prisma. Bruk **Node.js 24** for utvikling og testene (`.nvmrc`).

```bash
nvm use
npm ci
cp .env.example .env
```

Sett `DATABASE_URL` og en sikker `JWT_SECRET` i `.env`. Google/Microsoft-integrasjoner, e-post og SMS er valgfrie. Selve karteditoren og lokal eksport kan brukes uten innlogging. Kontrastberegningen skjer lokalt i nettleseren.

```bash
npx prisma migrate deploy
npm run dev
```

Åpne [localhost:3000](http://localhost:3000). Utvikling og produksjonsbygg bruker Webpack for å kopiere riktig PDF.js-worker fra den installerte pakken.

## Oppgradering av eksisterende installasjon

**Kjør databasemigreringen før den nye appversjonen settes i produksjon:**

```bash
npm ci
npx prisma migrate deploy
npm run build
npm start
```

Migreringen `20261210140000_persist_map_orientation` legger til `northOffset`, `compassLetters`, `mapSource` og `transformVersion`. Eksisterende kart og brukere beholdes. De nye kolonnene har bakoverkompatible standardverdier.

Eldre kart får versjon 1 i databasen. Ved åpning konverteres gyldige lagrede zoom-/panorerings-/rotasjonsverdier matematisk til den felles bildetransformasjonen. Kjente kartposisjoner beholdes, også der kartdelene tidligere roterte rundt ulike sentre. Neste lagring skriver versjon 2; nye kart bruker versjon 2 fra starten. Editor og delt visning bruker samme konvertering.

Den gamle CSS-koden kunne gi ugyldige bakgrunnsposisjoner som `--50px`. En slik nettlesertilstand ble aldri lagret og kan ikke rekonstrueres sikkert. Konverteringen bruker de tilsiktede tallverdiene. Utilsiktet repetisjon av kartbildet og blanke hjørner fra klipping før rotasjon videreføres ikke. Kart som var berørt av disse gamle feilene bør sammenlignes med den godkjente kartreferansen etter oppgraderingen.

Det er ingen automatisk utrulling eller migrering av en produksjonsdatabase i utviklingsskriptene. Bruk installasjonens vanlige releaseprosess og databasebackup.

## Verifisering

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

Enhetstestene bruker Node 24 sin TypeScript-støtte, uten ekstra testrammeverk. De dekker felles geometri, ujevne delgrenser, delvise gridceller, AA-referanser, nordretning, ekstreme tall, eldre kart, global transformasjon av egne utsnitt, validering, delingslenker og kodebaserte tilgangstokens.

Nettlesertester med Playwright:

```bash
npx playwright install chromium
npm run test:browser
```

Et eksisterende Chromium-program kan velges med `CHROMIUM_PATH=/sti/til/chromium`. Testene starter og stopper sin egen lokale Next-prosess og må kjøres sekvensielt. Ikke kjør `next dev` eller produksjonsbygg i samme arbeidsmappe samtidig med testene.

Editorens integrasjonstest kan også kjøres mot et ferdig produksjonsbygg med `EDITOR_TEST_SERVER_MODE=start node tests/editor.browser.cjs` etter `npm run build`.

Skjermbilder av 12 kartvarianter og faktiske PNG-/ZIP-eksporter kan gjenskapes etter et produksjonsbygg:

```bash
DEMO_OUTPUT_DIR=/sti/til/skjermbilder node tests/demo-captures.browser.cjs
```

Serien viser enkeltkart med og uten referansefarger, 0°/90°/180°/270°/45° rotasjon, retningsbokstaver, egne farger, seks kartdeler, delt visning og mobil. Testen kontrollerer at nordpil og retningsfelt ligger utenfor kart og koordinater, og at de eksporterte fargekantene har riktig farge og plassering. Festivalområdet er en fiktiv illustrasjon i `tests/fixtures/festival-demo.svg`.

Kartfliser, søk, innlogging og lagring simuleres i nettlesertestene. De kontrollerer faktiske brukerhandlinger, komponentvisning, nedlastinger og de innsendte kartdataene. De erstatter ikke en kontroll av installasjonens virkelige database, OAuth-konfigurasjon eller Mapbox-token.

## Geometri og vedlikehold

- `src/lib/map-geometry.ts`: kartdelgrenser, bildematrise, gridceller, koordinater og kompassposisjon.
- `src/lib/map-document.ts`: validert dokumentinnlasting, standardverdier og felles transformasjoner.
- `src/lib/map-transform-upgrade.ts`: versjonert konvertering av tidligere bildetransformasjoner.
- `src/lib/map-export.ts`: én eksportmotor for PNG/ZIP, Google Drive og OneDrive.
- `src/lib/map-source.ts`: kartprojeksjon, utsnittsgrenser, synlige kartfliser og søkeresultater.
- `src/lib/shared-map.ts`: samme dokumenttolking for delingsvisningen som editoren.

Alle endringer i bildeforflytning, rotasjon eller deling bør bruke den felles geometrien. Ikke innfør egne CSS-bakgrunnsberegninger eller en separat eksportformel.

Se [LICENSE](LICENSE) for lisensen og [SECURITY.md](SECURITY.md) for sikkerhetsinformasjon.
