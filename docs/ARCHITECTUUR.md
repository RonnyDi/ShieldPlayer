# Architectuur en keuzes

## Electron of Capacitor?

**Capacitor.** De Shield draait Android TV; Electron bestaat alleen voor
Windows, macOS en Linux. Capacitor zet je HTML/CSS/JS in een Android-WebView
(Chromium) en geeft via plugins toegang tot native dingen (bestanden,
MediaStore, de terugknop). Je huidige kennis is dus precies genoeg, en code
uit Archiv (CSS-variabelen, formattering, bibliotheekmodel) is herbruikbaar.

## Canvas of DOM?

**Gewone DOM.** Een `<canvas>` voor de hele interface betekent dat je zelf
tekst moet tekenen, afkappen met "…", scrollen, focus, thema's en hit-testing
moet bouwen. Dat is veel werk voor iets wat HTML/CSS gratis en scherper doet.
Wat wél zwaar kan worden – lange lijsten – lossen we op met een virtuele lijst
(`js/virtual-list.js`): ook bij 20.000 nummers staan er maar ±25 rijen in de DOM.

Een canvas kan later nuttig zijn voor één onderdeel, bijvoorbeeld een
visualizer of een vervaagde hoes als achtergrond in "Nu aan het spelen".

## Ontwerp voor de tv (10-foot UI)

* **Maat:** de WebView op een 1080p-tv is 960 × 540 CSS-pixels. Alles staat in
  `rem`, en `1rem` schaalt mee met het venster (op 960 breed = 16 px), dus de
  app ziet er in de browser en op elke tv hetzelfde uit.
* **iTunes-selectie = tv-focus.** In iTunes is de selectie helderblauw in de
  lijst met focus en grijsblauw in de andere lijsten. Dat is precies wat je op
  een tv nodig hebt: je ziet in elke kolom wat er gekozen is, en waar de remote
  nu "zit".
* **Zones in plaats van vrije spatial navigation.** Bovenbalk, zijbalk,
  Artiesten, Albums, Nummers. Op/neer beweegt binnen een kolom; links/rechts
  gaat naar de buurkolom; Terug gaat een kolom terug. Voorspelbaar, dus
  intuïtief.
* **Live bladeren.** Net als de kolombrowser van iTunes: met de focus over een
  artiest gaan vult meteen de albums en nummers. Geen extra OK nodig.
* **Uitleg onderaan.** De statusbalk toont altijd wat de knoppen nu doen.
* **OK vasthouden** opent een optiemenu (Volgende afspelen, Later afspelen,
  Ga naar artiest/album). Dat is de Android TV-conventie.
* **Screensaver-gedrag:** na een minuut zonder invoer tijdens het afspelen
  verschijnt "Nu aan het spelen" schermvullend.
* **Geen volumeschuif:** het volume regelt de tv of versterker.

## Volgende stappen

1. ~~Echte muziek lezen~~ – klaar, zie hieronder.
2. ~~Afspelen op de achtergrond~~ – klaar, zie hieronder.
3. ~~Netwerkbronnen: gedeelde map (SMB)~~ – klaar, zie hieronder. Later
   eventueel DLNA/UPnP of een server zoals Jellyfin/Navidrome (Subsonic-API),
   met dezelfde trackvorm.
4. ~~Snel springen in lange lijsten~~ – klaar, zie hieronder.
5. ~~Bibliotheek in de cache~~ – klaar, zie hieronder.

## Muziek van de Shield (native plugin)

```
android/app/src/main/java/io/github/ronnydi/shieldplayer/
  MusicLibraryPlugin.java   Capacitor-plugin "MusicLibrary": toestemming + MediaStore uitlezen
  MediaRequestHandler.java  serveert /_shieldplayer_/audio/<id> en /_shieldplayer_/art/<albumId>
  ShieldWebViewClient.java  hangt de handler in de WebView van Capacitor
  MainActivity.java         registreert de plugin en de WebViewClient
```

* **Bron van de gegevens:** Android's MediaStore, de index die het systeem
  zelf bijhoudt van alle muziek op interne opslag, USB en SD. Geen eigen
  scanner of tag-lezer nodig. Albumartiest, genre en schijfnummer zijn er
  vanaf Android 11 (de Shield draait Android 11).
* **Toestemming:** `READ_EXTERNAL_STORAGE` (Android 12 en ouder) of
  `READ_MEDIA_AUDIO` (13+). Heeft de gebruiker eerder geweigerd, dan opent de
  knop de app-instellingen; bij terugkomst probeert de app het opnieuw.
* **Waarom een eigen route voor audio?** `Capacitor.convertFileSrc()` gaat via
  Capacitor's ingebouwde server, en die negeert de startpositie van
  Range-verzoeken. `<audio>` gebruikt Range om te spoelen en om de index aan
  het eind van M4A-bestanden te lezen. `MediaRequestHandler` springt wél naar
  de gevraagde positie (antwoord 206 met `Content-Range`). Alleen numerieke
  MediaStore-id's zijn toegestaan, dus er is via deze route geen willekeurig
  bestand op te vragen.
* **Hoezen:** via `ContentResolver.loadThumbnail()` op het album (Android
  10+), die Android zelf uit de ingesloten artwork haalt en bewaart. In JS
  wordt een hoes eerst stil geladen; lukt dat niet, dan blijft de placeholder
  staan (`paintCover` in `www/js/format.js`).

Getest: de Java-code compileert en de debug-APK bouwt; de JS-kant is getest met
een nagebootste plugin in de browser. Nog niet getest op een echte Shield.

## Afspelen op de achtergrond

```
android/app/src/main/java/io/github/ronnydi/shieldplayer/
  PlaybackService.java     foreground service met ExoPlayer + MediaSession (Media3)
  NativePlayerPlugin.java  Capacitor-plugin "NativePlayer": JS ↔ service (MediaController)
  MainActivity.java        stuurt media-toetsen van de remote naar de native speler
www/js/player.js           Player (wachtrij) + HtmlBackend (browser) / NativeBackend (Shield)
```

* **Taakverdeling.** JavaScript blijft de baas over de wachtrij: shuffle,
  "Volgende afspelen", "Hierna". Bij elke wijziging krijgt de native speler de
  afspeelvolgorde (of alleen de wijziging: invoegen/verwijderen). De native
  speler speelt die af en gaat zelf naar het volgende nummer, ook als de app
  op de achtergrond staat of door Android is opgeruimd.
* **Terugmelden.** De service meldt elke verandering met het event `state`
  (`playing`, `index`, `mediaId`, `position`, `duration`). `NativeBackend`
  neemt een nieuwe `index` alleen over als `mediaId` klopt met de eigen
  volgorde: tijdens het vervangen van de wachtrij komen tussenstanden voorbij.
  De speeltijd loopt tussen events door op de klok van de WebView.
* **Naadloos.** Speelt het huidige nummer al (bijv. shuffle aan/uit), dan
  vervangt `setQueue` alleen de nummers eromheen; het geluid hapert niet.
* **App opnieuw geopend terwijl de muziek doorspeelde?** Na het laden van de
  bibliotheek vraagt `Player.restore()` de wachtrij van de service op en neemt
  die over.
* **Remote.** Op de voorgrond vangt `MainActivity.dispatchKeyEvent` de
  media-toetsen (play/pauze, volgende, vorige, spoelen) af en stuurt ze naar
  de native speler, zodat een druk nooit dubbel telt. Op de achtergrond stuurt
  Android ze zelf naar de MediaSession. Is er nog niets geladen, dan gaan ze
  gewoon naar JavaScript (OK = afspelen vanaf de selectie).
* **Netjes gedrag.** Audio focus (pauzeren als een andere app geluid maakt),
  pauzeren als een koptelefoon/Bluetooth-verbinding wegvalt, en een
  "Nu aan het spelen"-kaart op Android TV met titel, artiest en hoes.
* **De kaart.** "Openen" start de app zoals het startscherm dat doet
  (`FLAG_ACTIVITY_NEW_TASK`). "Stoppen" roept `Player.stop()` aan; een
  `ForwardingPlayer` vangt dat op en sluit de sessie en de service af (kaart
  weg) en sluit de app als die niet in beeld is. De plugin krijgt dan
  `onDisconnected` en meldt `{ stopped: true }`; JavaScript onthoudt de
  wachtrij en stuurt die bij de volgende keer afspelen opnieuw mee.
* In de browser (`npm run dev`) wordt gewoon het `<audio>`-element gebruikt.

Getest: de Java-code compileert en de APK bouwt; de JS-kant is getest met een
nagebootste native speler (doorgaan naar het volgende nummer, shuffle zonder
hapering, wachtrij herstellen). Nog niet getest op een echte Shield.

## Snel springen (A–Z)

Twee manieren, allebei zonder extra knoppen op de remote:

* **▲/▼ vasthouden** in een alfabetische lijst (Artiesten, en Albums als
  "Alle artiesten" gekozen is) springt elke ±0,25 s een letter verder, met
  een grote letter midden in de kolom. Omhoog gaat eerst naar het begin van de
  huidige letter, net als "vorige" op een cd-speler. In andere lijsten scrollt
  vasthouden na 1,5 s vijf rijen per stap. Vasthouden schiet nooit de lijst
  uit (dus niet per ongeluk naar de bovenbalk of de volgende kolom).
* **OK vasthouden** in Artiesten of Albums opent een A–Z-raster (9 × 3).
  Letters zonder artiesten zijn gedimd; kies je er toch een, dan spring je
  naar de eerstvolgende letter.

De beginletter (`letterOf` in `www/js/format.js`) negeert accenten (É → E);
cijfers en tekens vallen onder #. Dat sluit aan op de sortering van de lijsten
(`Intl.Collator`). Het vasthouden komt uit `keys.js` (`{ held, heldMs }` bij
herhaalde keydown-events), de sprongen zitten in `VirtualList` en `ListZone`,
het raster is een `GridZone` (`www/js/focus.js`).

## Netwerkmappen (SMB)

Gekozen voor SMB omdat bijna elke NAS, Windows-pc en Mac het standaard spreekt
en er geen server-software nodig is. Alles wat met het netwerk te maken heeft
zit native (Java), want een WebView kan geen SMB:

| Onderdeel | Wat het doet |
|---|---|
| `smb/SmbConnections` | Eén verbinding per map, met [smbj](https://github.com/hierynomus/smbj) (SMB 2/3). Bouncy Castle levert MD4 voor NTLM (zit niet in Android). Foutmeldingen worden codes: `host`, `connect`, `auth`, `share`, `path`, `denied`, `other`. |
| `smb/ShareStore` | Mappen in de privé `SharedPreferences` van de app (incl. wachtwoord), de index per map in `files/shares/<id>.json`, hoesjes in `files/covers/`. |
| `smb/ShareScanner` | Loopt de map door, leest tags met `MediaMetadataRetriever` via een eigen `MediaDataSource` die over SMB leest (met een cache van 64 KB-blokken, dus alleen de stukjes met tags gaan over het netwerk). Opnieuw scannen leest alleen bestanden waarvan grootte of datum veranderd is. Hoesjes: ingesloten artwork, anders `cover.jpg`/`folder.jpg` in de map; opgeslagen als JPEG van 600 px. |
| `smb/SmbDataSource` + `ShieldDataSourceFactory` | ExoPlayer leest `smb://<map-id>/<pad>` rechtstreeks van de server, met spoelen. Andere adressen gaan naar de gewone `DefaultDataSource`. |
| `NetworkSharesPlugin` | JS-kant: `list`, `test`, `save` (test eerst), `remove`, `scan` (achtergrond, events `scan` met voortgang), `getTracks`. |
| `MediaRequestHandler` | Serveert de hoesjes als `/_shieldplayer_/cover/<naam>.jpg`. |

In JS voegt `sources/android.js` de nummers van de netwerkmappen bij die van
de MediaStore; voor de bibliotheek, de speler en de A–Z-sprongen is er geen
verschil. `network-ui.js` regelt de zijbalk, het menu en het formulier. Het
formulier is een `FormZone` (rijen, ▲▼ tussen rijen, ◀▶ binnen een rij); OK
op een veld geeft het echte invoerveld de focus en vraagt het schermtoetsenbord
op (`@capacitor/keyboard`). Zolang een veld de focus heeft, laat `keys.js` de
toetsen door; Enter of ▲▼ verlaat het veld weer.

Afspelen van netwerkmuziek gaat altijd via de native speler (op de Shield
altijd aanwezig); in een gewone browser zijn er geen netwerkmappen.

Getest: de SMB-laag tegen een lokale Samba-server (lijsten, lezen vanaf een
offset, gast, fout wachtwoord/share/pad/host, gesloten poort, opnieuw
verbinden); de interface met een nagebootste plugin (formulier met de D-pad,
testen, opslaan, voortgang, bibliotheek, wijzigen, verwijderen). Het scannen
(MediaMetadataRetriever) en afspelen zijn Android-code: die compileren en zitten
in de APK, maar zijn nog niet op een echte Shield getest.

## Bibliotheek in de cache

De MediaStore en de netwerkmappen uitlezen kost bij een grote bibliotheek een
paar seconden. `www/js/cache.js` bewaart daarom de laatst geladen bibliotheek
(nummers + afspeellijsten als lijst van id's) in IndexedDB, in de privé-opslag
van de WebView.

Opstarten (`start()` in `app.js`):

1. Cache lezen en meteen tonen; de native wachtrij wordt ook al hersteld.
   In de statusbalk staat "· bijwerken…".
2. Op de achtergrond de verse bibliotheek laden (`loadAndShow`).
3. Van de verse versie wordt een vingerafdruk gemaakt (`signature`: hash van
   nummers, afspeellijsten en toegang). Is die gelijk aan wat er al staat, dan
   verandert er niets op het scherm. Anders wordt de bibliotheek vervangen,
   waarbij de geselecteerde artiest, het album en het nummer blijven staan
   (`applySource`), en de focus in dezelfde kolom blijft.
4. De verse versie gaat de cache in.

Dat laatste gebeurt bij elke keer laden, dus ook na "Bibliotheek vernieuwen" en
na het scannen van een netwerkmap. De demo in de browser wordt niet bewaard.
Verandert de vorm van een nummer, verhoog dan `FORMAT` in `cache.js`; een oude
cache wordt dan genegeerd.

## Zoeken

Op een tv zonder toetsenbord is typen het lastigste deel van zoeken. Het
Android-toetsenbord kan (OK op een veld opent het, zoals bij netwerkmappen),
maar dat dekt op een tv bijna het hele scherm af, zodat je de resultaten niet
ziet meeveranderen. Daarom een eigen letterraster, zoals veel tv-apps doen:

* `search-ui.js`: raster van 6 kolommen (a–z, 0–9) met een onderste rij van
  drie brede toetsen (spatie, ⌫, wissen). Dat is een `GridZone` met
  `leaveEdges`, zodat ◀ aan de rand naar de zijbalk gaat en ▶ naar de
  resultaten; de brede toetsen hebben een eigen `move`.
* De resultaten zijn één `VirtualList` met kopjes (net als de zijbalk),
  dus ook duizenden treffers blijven vlot. Per groep maximaal 30 artiesten,
  50 albums en 300 nummers; het kopje noemt het totaal.
* `Library.search()` (`library.js`): genormaliseerde tekst (kleine letters,
  zonder accenten, leestekens als spatie) wordt bij de eerste zoekopdracht
  één keer opgebouwd en bij een nieuwe bibliotheek weggegooid. Elk woord moet
  voorkomen; wat met de zoekterm begint komt eerst, dan wat een woord heeft
  dat ermee begint, dan de rest. Zoeken in 20.000 nummers is zo een paar
  milliseconden per letter.
* `keys.js` krijgt een `typing()`-vraag mee: staat de focus in het zoekscherm,
  dan worden letters/cijfers/spatie van een echt toetsenbord `char` en
  Backspace `erase` (in plaats van Terug).
* Een nummer afspelen maakt van de gevonden nummers de wachtrij. Artiest en
  album openen in de kolombrowser (`showInBrowser`); de zoekterm blijft
  bewaard voor als je terugkomt.

## Albums (hoezenraster)

* `virtual-grid.js`: net als `VirtualList` alleen de zichtbare rijen in de
  DOM, maar dan als raster; het aantal kolommen volgt uit de breedte (op
  1080p vijf). Tegels die in beeld blijven worden hergebruikt, zodat hoezen
  niet flikkeren tijdens het scrollen; bij een nieuwe selectie wisselt alleen
  de class `sel`. De A–Z-methodes (`jumpLetter`, `jumpToLetter`, …) zijn
  dezelfde als die van `VirtualList`, dus ▲▼ vasthouden en het A–Z-raster
  werken hier ook.
* `albums-ui.js`: het raster (zone `albumgrid`, gesorteerd op artiest, jaar,
  titel) en de albumpagina (zones `albumbtns` en `albumtracks`). Terug sluit
  de albumpagina en zet de focus terug op dezelfde hoes. Een nieuwe
  bibliotheek (cache → vers, netwerkmap gescand) houdt het geselecteerde
  album vast en werkt een open albumpagina bij.
* `paintCover` (`format.js`): onthoudt nu welke elementen op een hoes wachten.
  Zonder dat bleef een tegel die opnieuw getekend werd terwijl zijn hoes nog
  laadde (scrollen in het raster) op de placeholder staan.
* `Player`: `shuffleList` (shuffle aan, beginnen bij een willekeurig nummer),
  `playNextAll` en `playLaterAll` voor een heel album.
* `setSource` in `app.js` kent nu drie weergaven in het hoofdgebied: de
  kolombrowser/lijst, Zoeken en Albums (`OWN_VIEWS`).

## Eigen afspeellijsten

* `playlists.js` (`PlaylistStore`): lijsten in `localStorage`
  (`shieldplayer.playlists`), per nummer `{ id, title, artist, album }`.
  `resolve()` zoekt de nummers op in de huidige bibliotheek: eerst op id, en
  lukt dat niet op titel + artiest + album (genormaliseerd). Een gevonden
  nieuw id wordt meteen opgeslagen. Wat niet gevonden wordt blijft in de lijst
  staan (`missing`), zodat nummers van een netwerkmap die even uit staat niet
  kwijtraken. `slots` koppelt de getoonde rijen aan de plekken in de opslag,
  zodat verwijderen en verplaatsen ook kloppen als er nummers ontbreken.
* `playlists-ui.js`: het naamvenster (`#prompt`, een `FormZone` met de focus
  meteen op Maken/Opslaan), "Zet in afspeellijst…", het lijstmenu en het
  bewaren van de wachtrij.
* `app.js`: eigen lijsten (`ownLists`) staan in de zijbalk boven die van
  Android. Elke wijziging in de store geeft een `change`-event; de zijbalk en
  een open lijst worden dan bijgewerkt. Verplaatsen is een modus: zolang
  `moving` gezet is, verschuiven ▲▼ het nummer (`swapSlots`) in plaats van de
  selectie, en OK, Terug of OK vasthouden stoppen de modus.
* `ButtonZone` scrollt de knop met focus in beeld, voor lange menu's (veel
  afspeellijsten).

