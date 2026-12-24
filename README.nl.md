# ShieldPlayer

*[English](README.md) · Nederlands*

Een intuïtieve muziekspeler voor de **Nvidia Shield** (Android TV) met een klassiek,
minimalistisch uiterlijk in de stijl van de oude iTunes. Helemaal te bedienen met
de Shield-remote. Open source onder de [MIT-licentie](LICENSE).

![Donker thema](docs/screenshot-donker.png)

## Wat kan ShieldPlayer?

**Muziek inlezen**
* Muziek van de Shield zelf, aangesloten USB-schijven en SD-kaarten.
* Gedeelde netwerkmappen (SMB), bijvoorbeeld op een NAS of pc: toevoegen met
  een formulier dat de servers in je netwerk kan zoeken, met verbindingstest
  en voortgang tijdens het scannen.
* De bibliotheek wordt onthouden: de app opent meteen en werkt op de
  achtergrond bij.

**Bladeren en vinden**
* Kolomweergave voor genre, artiest en album, met de nummers eronder.
* Albumweergave met hoezen in een raster, en per album een eigen pagina.
* Ontbreekt een hoes of klopt ze niet? Zoek er een op de Cover Art Archive.
* "Recent toegevoegd" met je nieuwste muziek.
* Snel naar een letter springen (A–Z) door een pijltje vast te houden.
* Zoeken met een letterraster op het scherm of met een toetsenbord; vindt
  artiesten, albums en nummers.

**Afspelen**
* Speelt door op de achtergrond, ook op het startscherm of in een andere app.
* Shuffle, herhalen (alles of één nummer) en "Hierna", met "volgende
  afspelen" en "later afspelen".
* De mediatoetsen op de afstandsbediening werken overal.
* "Nu aan het spelen"-kaart op het Google TV-startscherm, met Openen en Stoppen.
* Pauzeert vanzelf als een andere app geluid maakt of je koptelefoon wegvalt.

**Internetradio**
* Duizenden zenders uit de vrije zendergids van
  [radio-browser.info](https://www.radio-browser.info): zoeken, Populair, per
  land en per genre.
* "Mijn zenders" en "Recent beluisterd"; een eigen zender toevoegen met het
  adres van de stream (of een `.pls`/`.m3u`).
* Toont het nummer dat de zender nu speelt, ook op de Google TV-kaart.

**Afspeellijsten**
* Eigen lijsten maken, aanvullen, de volgorde aanpassen, hernoemen en
  verwijderen.
* De huidige wachtrij opslaan als afspeellijst.
* Afspeellijsten die al op Android staan, worden ook getoond.

**Taal**
* Beschikbaar in English, Deutsch, Español, Français, Italiano, Nederlands,
  Polski, Português (Brasil), Português (Portugal) en Svenska. De app volgt de
  taal van de Shield (Engels voor andere talen); bij Instellingen kies je
  eventueel een vaste taal.

**Bediening met de afstandsbediening**
* OK speelt af, OK lang indrukken opent een menu met opties, Terug gaat een
  stap terug.
* Onderaan het scherm staat altijd wat elke knop op dat moment doet.

**Installeren en updaten**
* Een ondertekende APK staat bij de
  [releases](https://github.com/RonnyDi/ShieldPlayer/releases); een nieuwe
  versie installeert als update over de vorige.

## Techniek in het kort

* **HTML, CSS en JavaScript** (ES-modules, geen framework, geen bundler).
* **Capacitor** verpakt de map `www/` als Android-app (Android TV / Leanback).
  Electron draait niet op Android en valt dus af.
* **Gewone DOM, geen `<canvas>`** voor de interface. Zie
  [docs/ARCHITECTUUR.md](docs/ARCHITECTUUR.md) voor het waarom.

## Ontwikkelen in de browser

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:8080. De remote zit op je toetsenbord:

| Remote               | Toetsenbord          | Doet                                        |
|----------------------|----------------------|---------------------------------------------|
| D-pad                | pijltjestoetsen      | bewegen; tegen de rand → volgende kolom      |
| OK                   | Enter                | openen / afspelen                           |
| OK vasthouden        | Enter vasthouden / M | optiemenu; in Artiesten/Albums: A–Z-raster  |
| ▲ ▼ vasthouden       | pijltje vasthouden   | per letter springen (Artiesten, Alle albums); elders sneller scrollen |
| Terug                | Escape / Backspace   | een kolom terug, menu sluiten                |
| Play/pauze           | spatie               | afspelen/pauzeren                           |
| ⏪ ⏩                | —                    | 10 s spoelen                                 |
| —                    | I                    | Nu aan het spelen                            |

In de browser speelt een **demobibliotheek** met verzonnen artiesten en
gegenereerde melodietjes, zodat je alles kunt testen zonder muziekbestanden.

## Op de Shield zetten

Nodig: Node.js 24+, Android Studio (met SDK) en ADB-debugging aan op de Shield
(Instellingen → Apparaatvoorkeuren → Over → 7× op "Build" klikken →
Ontwikkelaarsopties → Netwerkfoutopsporing).

```bash
adb connect <ip-van-je-shield>
```

```bash
npm run android:sync
```

```bash
npm run android:run
```

Of `npm run android:open` en vanuit Android Studio op ▶ drukken. Met
`chrome://inspect` op je pc kun je de WebView op de Shield live debuggen.

Dit installeert de **debugversie**: die heet op de Shield "ShieldPlayer debug"
en heeft een eigen app-id (`io.github.ronnydi.shieldplayer.debug`), zodat hij
naast de echte versie kan staan.

### Release-APK

De release is de versie om echt te gebruiken: sneller, niet te debuggen, en
ondertekend met je eigen sleutel. Het versienummer komt uit `package.json`
(`1.0.0` → versionCode 10000); verhoog het voor elke nieuwe release.

**De sleutel.** Een release moet ondertekend zijn, en elke update met
**dezelfde** sleutel, anders weigert Android hem als update te installeren.
De sleutel staat daarom niet in git. Zet de twee bestanden die je bij de eerste
release gekregen hebt (of zelf maakt, zie hieronder) in `android/`:

```
android/keystore.properties             (wachtwoorden; staat in .gitignore)
android/keystore/shieldplayer-release.jks  (de sleutel; staat in .gitignore)
```

Bewaar ze ook ergens veilig, bijvoorbeeld in een wachtwoordmanager. Een nieuwe
sleutel maken (alleen als je nog geen release verspreid hebt):

```bash
keytool -genkeypair -keystore android/keystore/shieldplayer-release.jks -storetype PKCS12 -alias shieldplayer -keyalg RSA -keysize 4096 -validity 36500 -dname "CN=ShieldPlayer"
```

met daarna een `android/keystore.properties`:

```
storeFile=keystore/shieldplayer-release.jks
storePassword=…
keyAlias=shieldplayer
keyPassword=…
```

Op een build-server kan het ook met omgevingsvariabelen:
`SHIELDPLAYER_KEYSTORE`, `SHIELDPLAYER_KEYSTORE_PASSWORD`,
`SHIELDPLAYER_KEY_ALIAS` en `SHIELDPLAYER_KEY_PASSWORD`.

**Bouwen.** De APK komt in `android/app/build/outputs/apk/release/app-release.apk`.

```bash
npm run android:release
```

(Op Windows: `npx cap sync android`, dan in `android/`: `gradlew.bat assembleRelease`.)

**Installeren** via ADB:

```bash
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

Zonder ADB: zet de APK op een USB-stick of in Google Drive en open hem op de
Shield met een bestandsbeheerder (bijv. "File Commander" of "X-plore"). Android
vraagt dan eenmalig of die app onbekende apps mag installeren.

Had je eerder een debugversie van vóór 0.9.0 geïnstalleerd (toen nog zonder
".debug" in het app-id)? Verwijder die dan eerst: hij heeft hetzelfde app-id
maar een andere sleutel. Je netwerkmappen en afspeellijsten van die testversie
gaan daarbij verloren.

### Bouwen via GitHub

`.github/workflows/android.yml` bouwt bij elke push en pull request:

* controleert de JavaScript en bouwt de **debug-APK**; die staat onder
  *Artifacts* onderaan de run (tabblad *Actions* op GitHub)
* bouwt ook de **ondertekende release-APK** zodra de sleutel als secret is
  ingesteld
* maakt bij een **versietag** (`v1.0.0`) een *Release* op GitHub met de APK
  erbij; de tag moet gelijk zijn aan de versie in `package.json`

Een release maken: verhoog `version` in `package.json` en zet dat op `main`.
Ga dan op GitHub naar *Releases → Draft a new release*, typ bij *Choose a tag*
een nieuwe tag (`v1.0.0`) op `main` en publiceer. De build zet de ondertekende
APK er na een paar minuten bij. Of vanaf je pc:
`git tag v1.0.0 && git push origin v1.0.0`.

De sleutel instellen (eenmalig): *Settings → Secrets and variables → Actions →
New repository secret*, vier keer:

| Naam | Waarde |
|---|---|
| `SHIELDPLAYER_KEYSTORE_BASE64` | de `.jks` als base64 (zie hieronder) |
| `SHIELDPLAYER_KEYSTORE_PASSWORD` | `storePassword` uit `keystore.properties` |
| `SHIELDPLAYER_KEY_ALIAS` | `shieldplayer` |
| `SHIELDPLAYER_KEY_PASSWORD` | `keyPassword` uit `keystore.properties` |

De base64-tekst maken (macOS/Linux; op Windows met PowerShell
`[Convert]::ToBase64String([IO.File]::ReadAllBytes("shieldplayer-release.jks"))`):

```bash
base64 -w0 android/keystore/shieldplayer-release.jks
```

(Op macOS zonder `-w0`.) De sleutel staat alleen tijdens de stap die de
release bouwt op de build-machine en wordt daarna gewist.

Een nieuwe versie uitbrengen: verhoog `version` in `package.json`, commit,
en push een tag:

```bash
git tag v0.9.1
```

```bash
git push origin v0.9.1
```

De release gebruikt (nog) geen R8-verkleining: de SMB- en cryptobibliotheken
gebruiken reflectie, en een release moet zich precies gedragen als de geteste
debugversie. Na testen op een Shield kan dat aan met keep-regels.

### Je muziek

Op de Shield leest ShieldPlayer alle muziek die Android kent: de interne opslag
(bijvoorbeeld de map `Music`) en aangesloten USB-schijven en SD-kaarten. Bij de
eerste start vraagt de app één keer om toestemming. Nieuwe muziek erbij gezet?
Kies **Muziek vernieuwen** onderaan de zijbalk. Albumhoezen komen uit de
bestanden zelf (ingesloten artwork); albums zonder hoes krijgen een rustige
placeholder. Afspeellijsten die Android kent (bijv. `.m3u`-bestanden) verschijnen
onder Afspeellijsten.

De bibliotheek wordt bewaard, dus bij de volgende start staat alles er meteen;
op de achtergrond kijkt ShieldPlayer of er iets veranderd is ("bijwerken…"
in de statusbalk) en werkt de lijsten bij zonder dat je cursor verspringt.

### Albums

![Albums](docs/screenshot-albums.png)

Kies **Albums** in de zijbalk voor al je albums als hoezen in een raster,
op artiest en jaar. Met de pijltjes loop je door het raster; ▲▼ vasthouden
springt per beginletter van de artiest.

* **OK** opent het album: grote hoes, genre, jaar, speelduur, de knoppen
  **Afspelen** en **Shuffle**, en de nummers. **Terug** brengt je naar
  dezelfde hoes in het raster.
* **OK vasthouden** op een hoes: Nu afspelen, Shuffle, Volgende afspelen,
  Later afspelen (het hele album), Ga naar artiest, Albumhoes zoeken, of
  Spring naar letter.

![Albumpagina](docs/screenshot-album.png)

**Albumhoes zoeken** (OK vasthouden op een album of nummer) zoekt het album op
[MusicBrainz](https://musicbrainz.org) en toont de hoezen van de
[Cover Art Archive](https://coverartarchive.org). Kies er een met de pijltjes
en OK; ze wordt op de Shield bewaard en geldt voor het hele album, ook op de
Google TV-kaart. **Oorspronkelijke hoes** in hetzelfde menu zet de oude terug.
Alleen de naam van het album en de artiest gaan naar MusicBrainz.

![Albumhoes zoeken](docs/screenshot-albumhoes.png)

### Eigen afspeellijsten

* **Nieuwe afspeellijst…** onderaan Afspeellijsten in de zijbalk. Er staat al
  een naam klaar ("Afspeellijst 1") en de focus staat op **Maken**, dus één keer
  OK is genoeg. Een eigen naam: ▲ naar het veld en OK voor het toetsenbord.
* **Zet in afspeellijst…** staat in het menu (OK vasthouden) van een nummer,
  een album (ook in het hoezenraster) en de zoekresultaten. Daar kun je ook
  meteen een nieuwe lijst maken. Nummers die er al in staan worden niet dubbel
  toegevoegd.
* In een eigen lijst geeft OK vasthouden op een nummer ook **Verplaatsen**
  (▲▼ schuift het nummer, OK = klaar) en **Verwijder uit afspeellijst**.
* OK vasthouden op een lijst in de zijbalk: Nu afspelen, Shuffle, Naam
  wijzigen, Verwijderen.
* OK vasthouden op **Hierna**: **Bewaar als afspeellijst…** (het huidige
  nummer plus de wachtrij).

![Verplaatsen in een afspeellijst](docs/screenshot-afspeellijst.png)

De lijsten staan in de app op de Shield. Nummers die even niet beschikbaar
zijn (bijvoorbeeld een netwerkmap die uit staat) blijven bewaard en komen
vanzelf terug; de statusbalk zegt hoeveel er ontbreken. Afspeellijsten van
Android zelf (`.m3u`) kun je afspelen maar niet wijzigen.

### Zoeken

![Zoeken](docs/screenshot-zoeken.png)

Kies **Zoeken** bovenaan de zijbalk. Links staat een letterraster: kies letters
met de pijltjes en OK; de resultaten rechts werken bij elke letter meteen bij,
in drie groepen: Artiesten, Albums en Nummers. Hoofdletters en accenten maken
niet uit ("beyonce" vindt "Beyoncé") en meerdere woorden mogen ("kreuners
gent"). Met ▶ ga je naar de resultaten:

* OK op een artiest of album opent die in de kolombrowser
* OK op een nummer speelt het af; de gevonden nummers worden de wachtrij
* OK vasthouden op een nummer geeft het gewone optiemenu

De zoekterm blijft bewaard als je weggaat. Een USB- of Bluetooth-toetsenbord
typt ook gewoon mee.

### Internetradio

Kies **Radio** in de zijbalk. Links staat een menu, rechts de zenders:

* **Mijn zenders** – je eigen lijst (met ★ gemarkeerd)
* **Recent beluisterd** – de laatste 30 zenders
* **Zoeken** – letterraster (of toetsenbord); zoekt op naam zodra je even stopt
* **Populair**, **Landen** en **Genres** – uit de zendergids. Landen staan op
  alfabet (pijltje vasthouden springt per letter), genres op populariteit.
  Terug brengt je van een land terug naar de lijst van landen.
* **Zender toevoegen…** – typ het adres van de stream (of van een `.pls`- of
  `.m3u`-bestand) en geef de zender een naam.

OK speelt een zender af; de getoonde zenders worden de wachtrij, dus ⏭ en ⏮
gaan naar de volgende of vorige zender. OK vasthouden geeft **Bewaar in Mijn
zenders**, **Verwijder uit Mijn zenders** en **Naam wijzigen…**. Bovenaan staat
LIVE in plaats van de resterende tijd; meldt de zender wat er speelt, dan zie
je het nummer en de artiest, ook in Nu aan het spelen en op de Google TV-kaart.

De zenderlijst komt van [radio-browser.info](https://www.radio-browser.info),
een vrije, door vrijwilligers bijgehouden zendergids. Een zender die niet (meer)
werkt, meldt de app met een korte melding. Zenders met `http://` en HLS
(`.m3u8`) werken ook.

### Muziek op een NAS of pc (netwerkmap)

![Netwerkmap toevoegen](docs/screenshot-netwerkmap.png)

Staat je muziek op een NAS of in een gedeelde Windows-/macOS-map? Kies in de
zijbalk onder **Netwerk** de optie **Netwerkmap toevoegen…** en vul in:

* **Server** – bij voorkeur het IP-adres, bijvoorbeeld `192.168.1.20`
  (computernamen worden op Android niet altijd gevonden). Of druk op ▶ voor
  **Servers zoeken**: na een paar seconden krijg je een lijst met de servers
  met gedeelde mappen in je netwerk (NAS, Mac, Linux en Windows-pc's); kies
  er een en het adres wordt ingevuld
* **Gedeelde map** – de naam van de share, bijvoorbeeld `Muziek`
* **Submap** – optioneel, als de muziek dieper in de share staat
* **Gebruikersnaam / wachtwoord** – van een account op de server. Windows 11
  en de meeste NAS'en en Linux-servers (Samba) staan geen gasttoegang meer
  toe; gebruik bij Windows je Windows-gebruikersnaam of het e-mailadres van je
  Microsoft-account. Laat beide alleen leeg voor een share die gasten toelaat

Druk OK op een veld om het schermtoetsenbord te openen; Enter springt naar het
volgende veld. Met **Verbinding testen** zie je meteen of het werkt. Na
**Opslaan** zoekt ShieldPlayer op de achtergrond naar muziek (de voortgang staat
in de zijbalk); de nummers verschijnen gewoon tussen je andere muziek.
**Muziek vernieuwen** leest daarna alleen nieuwe of gewijzigde bestanden.
OK op een netwerkmap geeft Opnieuw scannen, Wijzigen en Verwijderen.

Het wachtwoord staat alleen in de privé-opslag van de app op de Shield.
Netwerkmappen werken ook als je de app geen toegang tot de lokale muziek geeft.

### Op de achtergrond

Op de Shield speelt de muziek door als je naar het startscherm of een andere
app gaat. Play/pauze en volgende op de remote werken dan nog steeds, en Android
TV toont een "Nu aan het spelen"-kaart. Met "Openen" op die kaart kom je terug
in de app; "Stoppen" stopt de muziek, haalt de kaart weg en sluit de app. Druk je in de zijbalk op Terug, dan gaat
ShieldPlayer naar de achtergrond en speelt de muziek gewoon door.

Het Android-project (`android/`) is al aangepast voor Android TV: verschijnt in
het Shield-startscherm (Leanback-launcher + banner), geen touchscreen vereist,
liggend scherm en toestemming om muziek te lezen.

### De "Nu aan het spelen"-kaart

* **Pauze** (op de remote of op de kaart) pauzeert de muziek. Android TV haalt de
  kaart dan weg, maar ShieldPlayer draait gewoon door: druk nog eens op
  play/pauze en de muziek gaat verder en de kaart komt terug.
* **Openen** werkt pas nadat je de melding van ShieldPlayer (bij *Meldingen*)
  gezien hebt; de eerste druk houdt Google TV zelf tegen. Dat is bij andere apps
  (bijvoorbeeld Spotify) precies zo. Je kunt de app ook gewoon via het
  startscherm openen.

## Mappen

```
www/                 de app zelf (dit is wat Capacitor inpakt)
  index.html
  css/app.css        alle kleuren/maten in variabelen; donker + licht (geborsteld aluminium)
  js/app.js          opstart, koppelt alles aan elkaar
  js/i18n.js         taalkeuze; teksten per taal in js/lang/
  js/focus.js        focus-engine: zones en D-pad-navigatie
  js/keys.js         remote-toetsen → acties (incl. OK vasthouden)
  js/virtual-list.js lijsten die alleen zichtbare rijen tekenen (grote bibliotheken)
  js/library.js      artiesten/albums/nummers
  js/cache.js        bibliotheek bewaren in IndexedDB (snel opstarten)
  js/player.js       <audio>, wachtrij, shuffle, herhalen, "Hierna"
  js/network-ui.js   netwerkmappen: zijbalk, menu, formulier en servers zoeken
  js/covers.js       albumhoezen zoeken (MusicBrainz, Cover Art Archive)
  js/search-ui.js    zoeken: letterraster en resultaten
  js/albums-ui.js    albums als hoezenraster + albumpagina
  js/radio.js        internetradio: Mijn zenders, Recent, zendergids (radio-browser.info)
  js/radio-ui.js     internetradio: menu, letterraster en zenderlijst
  js/playlists.js    eigen afspeellijsten bewaren (localStorage)
  js/playlists-ui.js naamvenster en menu's voor afspeellijsten
  js/virtual-grid.js raster dat alleen zichtbare tegels tekent
  js/sources/        waar de muziek vandaan komt (demo, Android MediaStore, netwerkmappen)
android/             gegenereerd Capacitor-project, aangepast voor Android TV
scripts/dev-server.mjs  mini-webserver voor `npm run dev`
docs/ARCHITECTUUR.md    keuzes en volgende stappen
```

## Licentie

ShieldPlayer valt onder de [MIT-licentie](LICENSE). De app gebruikt
open-sourceonderdelen met hun eigen licentie; zie
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
