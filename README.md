# ShieldPlayer

![ShieldPlayer](docs/banner.png)

An intuitive music player for the **Nvidia Shield** and other **Android TV /
Google TV** devices, with a classic, minimalist look in the style of the old
iTunes. Fully controlled with the remote.

**[Download the latest version](https://github.com/RonnyDi/ShieldPlayer-releases/releases/latest)**

This repository only hosts the releases (the APK files) of ShieldPlayer.

![Dark theme](docs/dark.png)

| Light theme | Now Playing |
|---|---|
| ![Light theme](docs/light.png) | ![Now Playing](docs/now-playing.png) |

## What can ShieldPlayer do?

**Your music**
* Music on the Shield itself, connected USB drives and SD cards.
* Shared network folders (SMB), for example on a NAS or PC.
* The library is remembered: the app opens instantly and updates in the
  background.

**Browse and find**
* Column view for artist and album, with the songs below.
* Album view with covers in a grid, and a page for each album.
* "Recently Added", jump to a letter (A–Z), and search for artists, albums and
  songs.

**Playback**
* Keeps playing in the background, also on the home screen or in another app.
* Shuffle, repeat and "Up Next", with "Play Next" and "Play Later".
* The media buttons on the remote work everywhere.
* "Now Playing" card on the Google TV home screen.

**Internet radio**
* Thousands of stations from the free station guide
  [radio-browser.info](https://www.radio-browser.info): search, Popular, by
  country and by genre, plus your own stations.

**Playlists**
* Create, extend, reorder, rename and delete your own playlists.

**Languages**
* English, Deutsch, Español, Français, Italiano, Nederlands, Polski,
  Português (Brasil), Português (Portugal) and Svenska. The app follows the
  device language; under Settings you can pick a fixed language.

| Albums | Internet radio |
|---|---|
| ![Albums](docs/albums.png) | ![Internet radio](docs/radio.png) |

| Search | Network folder |
|---|---|
| ![Search](docs/search.png) | ![Network folder](docs/network.png) |

## Installing

ShieldPlayer is not in the Play Store; you install the APK yourself.
It needs Android 8.0 or newer.

1. Download `ShieldPlayer-x.y.z.apk` from the
   [latest release](https://github.com/RonnyDi/ShieldPlayer-releases/releases/latest).
2. Get it onto the Shield, for example:
   * **Downloader app** (free in the Play Store): enter the address of the APK
     from the release page.
   * **USB stick or Google Drive**: open the APK on the Shield with a file
     manager such as "File Commander" or "X-plore".
   * **ADB** from a computer: `adb install -r ShieldPlayer-x.y.z.apk`
3. The first time, Android asks whether that app may install unknown apps;
   allow it.
4. On first start ShieldPlayer asks for access to your music.

## Updating

Install the new APK the same way, over the existing version. Your library,
playlists and radio stations are kept. Every release is signed with the same
key, so Android accepts it as an update.

## Release notes

See the [releases](https://github.com/RonnyDi/ShieldPlayer-releases/releases)
for what changed in each version.
