# Wijzigingen

## 1.4.3

* Nummers van een netwerkmap stopten na een paar minuten met de melding dat
  de netwerkmap niet bereikbaar was. Oorzaak: de verbinding werd verbroken
  zodra ze 30 seconden stil lag, en dat gebeurt tijdens het afspelen telkens
  als de speler genoeg vooruit heeft geladen. Die limiet is weg.
* Valt de verbinding toch weg tijdens het afspelen, dan opent de app het
  bestand opnieuw en speelt verder op dezelfde plek.
* "De netwerkmap is niet bereikbaar" verschijnt alleen nog als de server echt
  niet antwoordt; andere fouten geven "Kan … niet afspelen".

## 1.4.2

* Staat een netwerkmap uit of is ze niet bereikbaar, dan meldt de app nu
  binnen enkele seconden dat het nummer niet kan spelen en waarom. Voordien
  gebeurde er minutenlang niets: de app wachtte zonder limiet op de server en
  probeerde het daarna nog drie keer opnieuw.
* Ook andere nummers die niet kunnen spelen (bijv. van een losgekoppelde
  USB-schijf) geven nu een melding.

## 1.4.1

* Netwerkmappen: verbinden lukte bij veel servers niet ("Connection reset",
  "Broken pipe"). Opgelost:
  * Servers die versleuteling (SMB3) eisen, weigerden elke aanmelding; de app
    biedt nu versleuteling aan.
  * Na één mislukte poging bleef de app een kapotte verbinding hergebruiken,
    zodat ook alle volgende pogingen mislukten. Zo'n verbinding wordt nu
    weggegooid en opnieuw opgebouwd.
  * Elke poging gebruikte dezelfde client-identiteit, waardoor servers met
    SMB 3.1.1 een tweede aanmelding weigerden. Elke map krijgt nu een eigen
    verbinding.
  * Weigert de server gasttoegang (Windows 11, de meeste NAS'en en Samba),
    dan zegt de app dat nu duidelijk: vul gebruikersnaam en wachtwoord in.
  * Gebruikersnaam mag ook in de vorm `PC\naam` of `DOMEIN\naam`.

## 1.4.0

* **Servers zoeken** in het formulier voor een netwerkmap: de knop naast het
  serverveld zoekt servers met gedeelde mappen (SMB) in je netwerk en vult het
  gekozen adres in. Vindt NAS'en en Macs (Bonjour) en Windows-pc's (poort 445,
  met de computernaam via NetBIOS).
* **Albumhoes zoeken**: OK vasthouden op een album of nummer geeft "Albumhoes
  zoeken". De app zoekt het album op MusicBrainz en toont de hoezen van de
  Cover Art Archive; de gekozen hoes geldt voor het hele album, ook op de Nu
  aan het spelen-kaart. "Oorspronkelijke hoes" zet het terug.
* Het optiemenu verschijnt nu ook netjes boven een formulier.

## 1.3.1

* **Open source**: de broncode staat nu onder de MIT-licentie in
  [deze repository](https://github.com/RonnyDi/ShieldPlayer), met de
  licenties van de gebruikte onderdelen in `THIRD_PARTY_NOTICES.md`. De
  releases worden voortaan ook hier gebouwd. Aan de app zelf verandert niets.

## 1.3.0

* **Acht nieuwe talen** voor de bediening: Deutsch, Español, Français,
  Italiano, Polski, Português (Brasil), Português (Portugal) en Svenska, naast
  English en Nederlands. Automatisch kiest Portugees per regio (Portugal of
  Brazilië).
* **Taalkeuze als menu**: Taal bij Instellingen opent een lijst met alle talen
  in plaats van bij elke klik door te schuiven.
* Enkele labels in de zijbalk ingekort zodat ze passen (Nederlands: "Muziek
  vernieuwen" en "Netwerkmap…").
* Het **diagnose-logboek** is weggehaald; het diende alleen om de Google
  TV-kaart te onderzoeken.

## 1.2.0

* **Engels als standaardtaal.** De app volgt de taal van de Shield; staat die
  op een taal die de app niet kent, dan is alles in het Engels (was:
  Nederlands). De banner op het startscherm zegt nu "MUSIC · RADIO".
* **Taalkeuze** bij Instellingen in de zijbalk: Automatisch (taal van de
  Shield), English of Nederlands.

## 1.1.1

* **Eigen icoon**: een metalen schild met een groene golf, als app-icoon, als
  banner op het startscherm en op het opstartscherm (in plaats van de
  standaardafbeeldingen van Capacitor). Het origineel staat in `docs/art/`.

## 1.1.0

* **Internetradio** (Radio in de zijbalk): zenders zoeken, Populair, per land
  en per genre uit de vrije zendergids van radio-browser.info; Mijn zenders,
  Recent beluisterd en een zender toevoegen met het adres van de stream
  (ook `.pls`/`.m3u`). Toont het nummer dat de zender meldt, ook op de
  Google TV-kaart. Speelt ook `http://`- en HLS-streams.
* De proef met "Weergeven vóór andere apps" (voor Openen op de kaart) is weer
  weggehaald: die hielp niet. Openen werkt pas nadat je de melding hebt
  bekeken; dat is een beperking van Google TV (Spotify doet hetzelfde).

## 1.0.2

* **Stoppen op de Nu aan het spelen-kaart werkt.** De kaart (de systeemapp
  tvrecommendations) gold voor de afspeelbibliotheek als "niet vertrouwd" en
  mocht alleen meekijken; zijn stopopdracht werd stilletjes genegeerd. Nu mag
  elke bediening de speler bedienen.

## 1.0.1

* **Diagnose-logboek** (Instellingen): laat zien wat de Nu aan het
  spelen-kaart en de remote naar de app sturen en waarom Android de app
  afsloot, om problemen op de Shield zelf te kunnen onderzoeken.

## 1.0.0

De eerste echte versie van ShieldPlayer: een muziekspeler voor de Nvidia
Shield in de stijl van het klassieke iTunes, te bedienen met de remote.

* **Bibliotheek** – muziek van de Shield, USB-schijven en SD-kaarten
  (MediaStore), plus gedeelde netwerkmappen (SMB). Wordt bewaard in een cache,
  zodat de app meteen opent en op de achtergrond bijwerkt.
* **Bladeren** – kolommen voor genre, artiest en album, een albumweergave met
  hoezen, "Recent toegevoegd" en snel springen naar een letter (A–Z).
* **Zoeken** – met een letterraster voor de remote of met een toetsenbord;
  vindt artiesten, albums en nummers.
* **Afspelen** – op de achtergrond doorspelen (Media3), shuffle en herhalen,
  "Hierna" met volgende/later afspelen, en de mediatoetsen van de remote.
* **Afspeellijsten** – zelf maken, aanvullen, ordenen, hernoemen en
  verwijderen; de wachtrij bewaren als lijst; Android-afspeellijsten tonen.
* **Android TV** – "Nu aan het spelen"-kaart op het startscherm met werkende
  Openen- en Stoppen-knoppen.
* **Bouwen** – ondertekende release-APK, en automatische builds en releases
  via GitHub Actions.
