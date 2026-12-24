# ShieldPlayer

*English · [Nederlands](README.nl.md)*

![ShieldPlayer](docs/banner.png)

An intuitive music player for the **Nvidia Shield** and other **Android TV /
Google TV** devices, with a classic, minimalist look in the style of the old
iTunes. Fully controlled with the remote. Open source under the
[MIT license](LICENSE).

**[Download the latest version](https://github.com/RonnyDi/ShieldPlayer/releases/latest)**

![Dark theme](docs/en/dark.png)

| Light theme | Now Playing |
|---|---|
| ![Light theme](docs/en/light.png) | ![Now Playing](docs/en/now-playing.png) |

## What can ShieldPlayer do?

**Your music**
* Music on the Shield itself, connected USB drives and SD cards.
* Shared network folders (SMB), for example on a NAS or PC: add them with a
  form that can find the servers in your network, including a connection test
  and progress while scanning.
* The library is remembered: the app opens instantly and updates in the
  background.

**Browse and find**
* Column view for genre, artist and album, with the songs below.
* Album view with covers in a grid, and a page for each album.
* Missing or wrong album cover? Search one on the Cover Art Archive.
* "Recently Added" with your newest music.
* Jump to a letter (A–Z) by holding an arrow.
* Search with an on-screen letter grid or a keyboard; finds artists, albums
  and songs.

**Playback**
* Keeps playing in the background, also on the home screen or in another app.
* Shuffle, repeat (all or one song) and "Up Next", with "Play Next" and
  "Play Later".
* The media buttons on the remote work everywhere.
* "Now Playing" card on the Google TV home screen, with Open and Stop.
* Pauses automatically when another app plays sound or your headphones
  disconnect.

**Internet radio**
* Thousands of stations from the free station guide
  [radio-browser.info](https://www.radio-browser.info): search, Popular, by
  country and by genre.
* "My stations" and "Recently played"; add your own station with the stream
  address (or a `.pls`/`.m3u`).
* Shows the song the station is playing, also on the Google TV card.

**Playlists**
* Create, extend, reorder, rename and delete your own playlists.
* Save the current queue as a playlist.
* Playlists already on Android are shown too.

**Language**
* Available in English, Deutsch, Español, Français, Italiano, Nederlands,
  Polski, Português (Brasil), Português (Portugal) and Svenska. The app follows
  the Shield's language (English for other languages); under Settings you can
  pick a fixed language.

**Remote control**
* OK plays, holding OK opens a menu with options, Back goes one step back.
* The bottom of the screen always shows what each button does right now.

**Install and update**
* A signed APK is attached to each
  [release](https://github.com/RonnyDi/ShieldPlayer/releases); a new version
  installs as an update over the previous one.

## Installing

ShieldPlayer is not in the Play Store; you install the APK yourself.
It needs Android 8.0 or newer.

1. Download `ShieldPlayer-x.y.z.apk` from the
   [latest release](https://github.com/RonnyDi/ShieldPlayer/releases/latest).
2. Get it onto the Shield, for example:
   * **Downloader app** (free in the Play Store): enter the address of the APK
     from the release page.
   * **USB stick or Google Drive**: open the APK on the Shield with a file
     manager such as "File Commander" or "X-plore".
   * **ADB** from a computer: `adb install -r ShieldPlayer-x.y.z.apk`
3. The first time, Android asks whether that app may install unknown apps;
   allow it.
4. On first start ShieldPlayer asks for access to your music.

**Updating:** install the new APK the same way, over the existing version. Your
library, playlists and radio stations are kept. Every release is signed with
the same key, so Android accepts it as an update.

## Technology in short

* **HTML, CSS and JavaScript** (ES modules, no framework, no bundler).
* **Capacitor** packages the `www/` folder as an Android app (Android TV /
  Leanback). Electron does not run on Android, so it was not an option.
* **Plain DOM, no `<canvas>`** for the interface. See
  [docs/ARCHITECTUUR.md](docs/ARCHITECTUUR.md) (Dutch) for the reasons.
* **Media3 (ExoPlayer)** plays music and radio in a background service.

## Developing in the browser

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:8080. The remote is on your keyboard:

| Remote               | Keyboard             | Does                                        |
|----------------------|----------------------|---------------------------------------------|
| D-pad                | arrow keys           | move; at the edge → next column             |
| OK                   | Enter                | open / play                                 |
| Hold OK              | hold Enter / M       | options menu; in Artists/Albums: A–Z grid   |
| Hold ▲ ▼             | hold an arrow        | jump per letter (Artists, All albums); elsewhere scroll faster |
| Back                 | Escape / Backspace   | one column back, close menu                 |
| Play/pause           | space                | play/pause                                  |
| ⏪ ⏩                | —                    | seek 10 s                                   |
| —                    | I                    | Now Playing                                 |

In the browser a **demo library** with made-up artists and generated tunes
plays, so you can test everything without music files.

## Putting it on the Shield

You need Node.js 24+, Android Studio (with the SDK) and ADB debugging enabled
on the Shield (Settings → Device Preferences → About → click "Build" 7 times →
Developer options → Network debugging).

```bash
adb connect <ip-of-your-shield>
```

```bash
npm run android:sync
```

```bash
npm run android:run
```

Or `npm run android:open` and press ▶ in Android Studio. With
`chrome://inspect` on your PC you can debug the WebView on the Shield live.

This installs the **debug build**: on the Shield it is called "ShieldPlayer
debug" and it has its own app id (`io.github.ronnydi.shieldplayer.debug`), so
it can sit next to the real version.

### Release APK

The release is the version for everyday use: faster, not debuggable, and
signed with your own key. The version number comes from `package.json`
(`1.0.0` → versionCode 10000); raise it for every new release.

**The key.** A release must be signed, and every update with the **same** key,
otherwise Android refuses to install it as an update. That is why the key is
not in git. Put the two files you received with the first release (or create
yourself, see below) in `android/`:

```
android/keystore.properties             (passwords; listed in .gitignore)
android/keystore/shieldplayer-release.jks  (the key; listed in .gitignore)
```

Also keep them somewhere safe, for example in a password manager. Creating a
new key (only if you have not distributed a release yet):

```bash
keytool -genkeypair -keystore android/keystore/shieldplayer-release.jks -storetype PKCS12 -alias shieldplayer -keyalg RSA -keysize 4096 -validity 36500 -dname "CN=ShieldPlayer"
```

followed by an `android/keystore.properties`:

```
storeFile=keystore/shieldplayer-release.jks
storePassword=…
keyAlias=shieldplayer
keyPassword=…
```

On a build server, environment variables work too:
`SHIELDPLAYER_KEYSTORE`, `SHIELDPLAYER_KEYSTORE_PASSWORD`,
`SHIELDPLAYER_KEY_ALIAS` and `SHIELDPLAYER_KEY_PASSWORD`.

**Building.** The APK ends up in `android/app/build/outputs/apk/release/app-release.apk`.

```bash
npm run android:release
```

(On Windows: `npx cap sync android`, then in `android/`: `gradlew.bat assembleRelease`.)

**Installing** via ADB:

```bash
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

Without ADB: put the APK on a USB stick or in Google Drive and open it on the
Shield with a file manager (e.g. "File Commander" or "X-plore"). Android asks
once whether that app may install unknown apps.

Did you install a debug build from before 0.9.0 (back then without ".debug" in
the app id)? Uninstall it first: it has the same app id but a different key.
The network folders and playlists of that test version are lost in the process.

### Building on GitHub

`.github/workflows/android.yml` runs on every push and pull request:

* checks the JavaScript and builds the **debug APK**; it is listed under
  *Artifacts* at the bottom of the run (*Actions* tab on GitHub)
* also builds the **signed release APK** once the key is configured as a secret
* on a **version tag** (`v1.0.0`) it attaches the APK to the GitHub *Release*;
  the tag must match the version in `package.json`

Making a release: raise `version` in `package.json` and get that onto `main`.
Then go to *Releases → Draft a new release* on GitHub, type a new tag
(`v1.0.0`) on `main` under *Choose a tag* and publish. The build attaches the
signed APK after a few minutes. Or from your PC:
`git tag v1.0.0 && git push origin v1.0.0`.

Setting up the key (once): *Settings → Secrets and variables → Actions →
New repository secret*, four times:

| Name | Value |
|---|---|
| `SHIELDPLAYER_KEYSTORE_BASE64` | the `.jks` as base64 (see below) |
| `SHIELDPLAYER_KEYSTORE_PASSWORD` | `storePassword` from `keystore.properties` |
| `SHIELDPLAYER_KEY_ALIAS` | `shieldplayer` |
| `SHIELDPLAYER_KEY_PASSWORD` | `keyPassword` from `keystore.properties` |

Creating the base64 text (macOS/Linux; on Windows with PowerShell
`[Convert]::ToBase64String([IO.File]::ReadAllBytes("shieldplayer-release.jks"))`):

```bash
base64 -w0 android/keystore/shieldplayer-release.jks
```

(On macOS without `-w0`.) The key is only present on the build machine during
the step that builds the release, and is wiped afterwards.

Releasing a new version: raise `version` in `package.json`, commit, and push a
tag:

```bash
git tag v0.9.1
```

```bash
git push origin v0.9.1
```

The release does not use R8 shrinking (yet): the SMB and crypto libraries use
reflection, and a release must behave exactly like the tested debug build.
After testing on a Shield this can be enabled with keep rules.

### Your music

On the Shield, ShieldPlayer reads all music Android knows about: internal
storage (for example the `Music` folder) and connected USB drives and SD
cards. On first start the app asks for permission once. Added new music?
Choose **Refresh Library** at the bottom of the sidebar. Album covers come from
the files themselves (embedded artwork); albums without a cover get a calm
placeholder. Playlists Android knows about (e.g. `.m3u` files) appear under
Playlists.

The library is saved, so on the next start everything is there right away; in
the background ShieldPlayer checks whether anything changed ("updating…" in
the status bar) and updates the lists without moving your cursor.

### Albums

![Albums](docs/en/albums.png)

Choose **Albums** in the sidebar to see all your albums as covers in a grid,
sorted by artist and year. Move through the grid with the arrows; holding ▲▼
jumps per first letter of the artist.

* **OK** opens the album: large cover, genre, year, duration, the **Play** and
  **Shuffle** buttons, and the songs. **Back** returns to the same cover in
  the grid.
* **Hold OK** on a cover: Play Now, Shuffle, Play Next, Play Later (the whole
  album), Go to Artist, Search Cover Art, or Jump to Letter.

![Album page](docs/en/album.png)

**Search Cover Art** (hold OK on an album or a song) looks the album up on
[MusicBrainz](https://musicbrainz.org) and shows the covers from the
[Cover Art Archive](https://coverartarchive.org). Choose one with the arrows and
OK; it is stored on the Shield and used for the whole album, also on the
Google TV card. **Use Original Cover** in the same menu puts the old one back.
Only the album and artist name are sent to MusicBrainz.

![Search Cover Art](docs/en/cover-art.png)

### Your own playlists

* **New Playlist…** at the bottom of Playlists in the sidebar. A name is
  already filled in ("Playlist 1") and the focus is on **Create**, so one press
  of OK is enough. For your own name: ▲ to the field and OK for the keyboard.
* **Add to Playlist…** is in the menu (hold OK) of a song, an album (also in
  the cover grid) and the search results. You can create a new playlist right
  there too. Songs already in the list are not added twice.
* In your own playlist, holding OK on a song also offers **Move** (▲▼ moves
  the song, OK = done) and **Remove from Playlist**.
* Hold OK on a playlist in the sidebar: Play Now, Shuffle, Rename, Delete.
* Hold OK on **Up Next**: **Save as Playlist…** (the current song plus the
  queue).

![Moving a song in a playlist](docs/en/playlist.png)

Playlists are stored in the app on the Shield. Songs that are temporarily
unavailable (for example on a network folder that is switched off) are kept
and come back by themselves; the status bar says how many are missing.
Android's own playlists (`.m3u`) can be played but not changed.

### Search

![Search](docs/en/search.png)

Choose **Search** at the top of the sidebar. On the left is a letter grid:
pick letters with the arrows and OK; the results on the right update with
every letter, in three groups: Artists, Albums and Songs. Case and accents do
not matter ("beyonce" finds "Beyoncé") and several words are fine ("kreuners
gent"). Press ▶ to go to the results:

* OK on an artist or album opens it in the column browser
* OK on a song plays it; the songs found become the queue
* Holding OK on a song gives the usual options menu

The search term is kept when you leave. A USB or Bluetooth keyboard types
along as well.

### Internet radio

![Internet radio](docs/en/radio.png)

Choose **Radio** in the sidebar. A menu is on the left, the stations on the
right:

* **My stations** – your own list (marked with ★)
* **Recently played** – the last 30 stations
* **Search** – letter grid (or keyboard); searches by name as soon as you pause
* **Popular**, **Countries** and **Genres** – from the station guide.
  Countries are alphabetical (hold an arrow to jump per letter), genres by
  popularity. Back takes you from a country to the list of countries.
* **Add station…** – type the address of the stream (or of a `.pls` or
  `.m3u` file) and give the station a name.

OK plays a station; the stations shown become the queue, so ⏭ and ⏮ go to the
next or previous station. Holding OK gives **Save to My stations**, **Remove
from My stations** and **Rename…**. At the top LIVE replaces the remaining
time; when the station reports what is playing, you see the song and artist,
also in Now Playing and on the Google TV card.

The station list comes from [radio-browser.info](https://www.radio-browser.info),
a free station guide maintained by volunteers. A station that does not work
(anymore) is reported with a short message. Stations with `http://` and HLS
(`.m3u8`) work too.

### Music on a NAS or PC (network folder)

![Add network folder](docs/en/network.png)

Is your music on a NAS or in a shared Windows/macOS folder? In the sidebar
under **Network**, choose **Add Network Folder…** and fill in:

* **Server** – preferably the IP address, for example `192.168.1.20`
  (computer names are not always found on Android). Or press ▶ to
  **Find servers**: after a few seconds you get a list of the servers with
  shared folders in your network (NAS, Mac, Linux and Windows PCs); choose one
  and its address is filled in
* **Shared folder** – the name of the share, for example `Music`
* **Subfolder** – optional, if the music is deeper inside the share
* **User name / password** – of an account on the server. Windows 11 and most
  NAS and Linux (Samba) servers no longer allow guest access; on Windows use
  your Windows user name or the e-mail address of your Microsoft account.
  Leave both empty only for a share that allows guests

Press OK on a field to open the on-screen keyboard; Enter jumps to the next
field. **Test connection** shows right away whether it works. After **Save**,
ShieldPlayer looks for music in the background (progress is shown in the
sidebar); the songs simply appear among your other music. **Refresh Library**
afterwards only reads new or changed files. OK on a network folder offers Scan
Again, Edit and Remove.

The password is only stored in the app's private storage on the Shield.
Network folders also work if you do not give the app access to local music.

### In the background

On the Shield the music keeps playing when you go to the home screen or
another app. Play/pause and next on the remote still work, and Android TV
shows a "Now Playing" card. "Open" on that card brings you back to the app;
"Stop" stops the music, removes the card and closes the app. Pressing Back in
the sidebar sends ShieldPlayer to the background while the music keeps
playing.

The Android project (`android/`) is already set up for Android TV: it appears
on the Shield home screen (Leanback launcher + banner), needs no touchscreen,
uses landscape, and asks permission to read music.

### The "Now Playing" card

* **Pause** (on the remote or on the card) pauses the music. Android TV then
  removes the card, but ShieldPlayer keeps running: press play/pause again and
  the music continues and the card comes back.
* **Open** only works after you have seen ShieldPlayer's notification (under
  *Notifications*); Google TV itself blocks the first press. Other apps (for
  example Spotify) behave exactly the same. You can also simply open the app
  from the home screen.

## Folders

```
www/                 the app itself (this is what Capacitor packages)
  index.html
  css/app.css        all colours/sizes in variables; dark + light (brushed aluminium)
  js/app.js          startup, wires everything together
  js/i18n.js         language choice; texts per language in js/lang/
  js/focus.js        focus engine: zones and D-pad navigation
  js/keys.js         remote keys → actions (incl. holding OK)
  js/virtual-list.js lists that only draw visible rows (large libraries)
  js/library.js      artists/albums/songs
  js/cache.js        library saved in IndexedDB (fast startup)
  js/player.js       <audio>, queue, shuffle, repeat, "Up Next"
  js/network-ui.js   network folders: sidebar, menu, form and finding servers
  js/covers.js       searching album covers (MusicBrainz, Cover Art Archive)
  js/search-ui.js    search: letter grid and results
  js/albums-ui.js    albums as a cover grid + album page
  js/radio.js        internet radio: My stations, Recent, station guide (radio-browser.info)
  js/radio-ui.js     internet radio: menu, letter grid and station list
  js/playlists.js    your own playlists (localStorage)
  js/playlists-ui.js name dialog and menus for playlists
  js/virtual-grid.js grid that only draws visible tiles
  js/sources/        where the music comes from (demo, Android MediaStore, network folders)
android/             generated Capacitor project, adapted for Android TV
scripts/dev-server.mjs  small web server for `npm run dev`
docs/ARCHITECTUUR.md    design decisions and next steps (Dutch)
docs/art/            source image of the app icon
```

## License

ShieldPlayer is released under the [MIT license](LICENSE). It uses open-source
components under their own licenses; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
