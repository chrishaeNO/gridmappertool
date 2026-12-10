# Oppgradering av den operative kartflyten

## Problemer som er rettet

| Tidligere problem | Endring |
| --- | --- |
| Kartmarkeringen flyttet første hjørne mens markeringen ble dratt | Første punkt er uforanderlig til markeringen avsluttes. |
| Kartvelgeren var ikke koblet til hovedflyten og krevde Mapbox-token | Norsk startskjerm med direkte kartvalg, åpne adresse-/stedsnavnsøk og standard gatekart uten nøkkel. |
| Zoom og plassering ble nullstilt ved åpning av lagret kart | Hele dokumentet gjenopprettes samlet; bare ny import nullstiller geometri. |
| Ulike rotasjonssentre gav feil skjøter mellom kartdelene | En felles transformasjon av originalbildet skjer før delene klippes ut. |
| Smale ruter og kanter forsvant ved ujevn oppdeling | Hele originalkartet og ekte delvise gridceller langs ytterkanten beholdes. |
| Samme radnummer kom nederst på én kartdel og øverst på neste | Delingslinjene følger gridlinjene. Hver gridrad tilhører én del i høyden, med fortløpende nummerering. Det samme gjelder bokstaver mot høyre. |
| Tall og lange bokstavreferanser kunne kollidere ved tett grid og zoom | Felles utvalg av akseetiketter tar hensyn til både tekstens størrelse og visningsskala. Referansene endres ikke. |
| Desimalavrunding kunne lage en ekstra nesten usynlig rad eller kolonne | Grenseberegningen korrigerer regneavrunding uten å fjerne ekte delvise ruter. |
| Draavstanden var feil ved tilpasset visningsskala | Pointer-bevegelsen omregnes fra skjermpiksler til kartpiksler. |
| Roterte bilder utenfor et klippet SVG-utsnitt forstyrret drag og ruteklikk | Den faktiske SVG-skjermmatrisen brukes til koordinater og draavstand, i stedet for bildeboksens utstrekning. |
| Visningszoom endret kartutsnittet | Visningszoom og dokumentets kartplassering er atskilt. |
| Justering av delzoom/pan kunne slette rotasjonen | Delinnstillinger flettes med alle eksisterende transformasjonsverdier. |
| Deling kunne vise eldre kartdata | Siste dokument lagres før delingsdialogen åpnes. |
| Eksport og Drive brukte forskjellige formler | Alle eksportveier bruker samme renderer og geometri. |
| Kartoversikten hentet alle store kartbilder samtidig | Listekallet henter bare metadata; kartbildet lastes når et bestemt kart åpnes. |
| Retningsbokstaver kunne vise feil nord ved rotasjon | Nordpil og retningsmarkører følger kildens nordretning og aktuell rotasjon. |
| Nordpil og retningsbokstaver dekket gridruter | Eget retningsfelt under hver kartdel; arbeidsflatens kompass ligger i verktøylinjen. |
| Hvit referansekant forsvant mot hvit bakgrunn | Fire tydelige fargebånd med omriss i egne felt utenfor koordinatene. |
| Kompassinnstillinger kunne ikke lagres i databasen | Manglende felter er lagt til med en additiv migrering og validering. |
| Lagre/gjenåpne kunne flytte eldre kart på nytt | Versjonert konvertering bevarer gyldige kartposisjoner og kjøres én gang. |
| Nytt kart under en pågående lagring kunne få forrige kart-ID | Dokumentgenerasjon hindrer gamle asynkrone svar i å overta et nytt dokument. |
| Innlogging via lagring kunne miste den ventende handlingen | Vellykket innlogging fortsetter den forespurte lagringen/delingen. |
| Nye brukere manglet navn og korrekt passordvalidering i registreringsdialogen | Navn og serverens passordkrav valideres i registreringsdialogen; innlogging følger egen validering. |

## Utrulling

1. Bruk vanlig databasebackup og releaseprosess.
2. Kjør `npm ci` og `npx prisma migrate deploy` med installasjonens databasekonfigurasjon.
3. Bygg med `npm run build` og publiser gjennom prosjektets eksisterende utrulling.
4. Kontroller eksisterende, godkjente kart som var berørt av den gamle CSS-feilen, og bekreft ønsket kildekvalitet etter optimalisering av store bilder.

Migreringen legger til fire kolonner, og sletter ingen eksisterende kart. Ingen produksjonsdatabase inngår i de lokale testene.

## Kontrollert i denne endringen

- 55 automatiske tester for geometri, delgrenser, fortløpende rad-/kolonneområder, desimalavrunding, delvise ruter, tekstkollisjoner, nordretning, frie kart-/koordinatflater, tidligere lagrede kart, transformasjoner, validering og tilgangstokens.
- Produksjonsbygg med TypeScript-kontroll og generering av alle appens ruter.
- ESLint uten feil. Ni advarsler i eksisterende font-, profil- og integrasjonskode ligger utenfor denne endringen.
- Playwright kontrollerer reelle brukerhandlinger og faktiske PNG-/ZIP-nedlastinger, inkludert roterte kartdeler, SVG-koordinater, AA-referanser, gjenåpning, delingslenker, mobilvisning, innlogging og PDF-worker.
- Nummereringskontrollen bekrefter 14 ruteklikk ved delingsgrenser, samsvar mellom alle seks kartdelenes akseetiketter og PNG-eksportene, 464 av 464 bildepunkter rundt delingslinjene mot en eksport av hele kartet, og 36 av 36 bildepunkter mellom visning og eksport. Et tett 5-pikslers rutenett ved minst 200 % visningszoom har ingen kolliderende akseetiketter.
- En egen bildeserie dekker 12 varianter. 14 faktiske PNG-eksporter og en ZIP med seks kartdeler er kontrollert for nordpilens plassering utenfor grid og koordinater, og for korrekte farger på hver rammeside.

Innlogging, lagring, kartfliser, søkeresultater og tilgangssvar simuleres i nettlesertestene. Databasemigreringen er ikke kjørt mot en produksjonsdatabase, og eksterne OAuth-kontoer/Mapbox-token er ikke testet. Testbildene under er et konstruert festivalområde, ikke et virkelig arrangementskart.

## Skjermbilder

### Editor med seks kartdeler

![Editor med seks kartdeler og nordpiler](screenshots/editor-six-sheets.png)

Demokartet er 1601 × 1003 piksler med 100-pikslers gridruter. Oppdelingen følger gridlinjene ved x = 500/1100 og y = 500. Hele bildeflaten er med, inkludert den ekte smale Q-kolonnen og rad 11 langs ytterkanten.

| Kartdel | Kolonner | Rader |
| --- | --- | --- |
| Hovedscene | A–E | 1–5 |
| Inngang | F–K | 1–5 |
| Servering | L–Q | 1–5 |
| Sanitet | A–E | 6–11 |
| Publikumsfelt | F–K | 6–11 |
| Backstage | L–Q | 6–11 |

Radnumrene er felles for kartdeler som ligger ved siden av hverandre; bokstavområdene skiller dem. Hver fullstendige rutereferanse forekommer på én kartdel.

### Kartvalg og adressefelt

![Kartvelger med adressefelt og markert utsnitt; simulerte kartfliser](screenshots/map-picker.png)

### En delt kartdel

![Delt visning av Backstage med riktige delgrenser](screenshots/shared-backstage.png)

### Mobil og eksport

[Mobilvisning](screenshots/editor-mobile.png) · [Faktisk PNG-eksport fra testen](screenshots/export-backstage.png)

## Avgrensninger

- Standardkart og søk trenger nettforbindelse. Verktøyet tilbyr ikke frakoblet lagring av kartfliser.
- Ett delkart i en delingslenke er en startvisning; tilgangskoden gjelder hele kartet.
- Avstander i terrenget er ikke kalibrert. Et rutenett gir entydige posisjonsreferanser.
- PDF-import bruker første side, med melding for flersidige dokumenter.
- Mapbox-satellitt krever gyldig publiserbar token og leverandøravtale.
- Bildestørrelse og eksportflater har eksplisitte grenser for stabil nettleserbruk. Originalfiler kan bevares separat av brukeren.
