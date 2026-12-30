<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="logo/zibellino/zibellino-marchio-scuro.svg"><img src="logo/zibellino/zibellino-marchio-chiaro.svg" alt="Anime List Manager" width="420"></picture></p>

[Italiano](README.md) · **English**

A personal, self-hosted anime list: what you have seen, which episode you are on, who you are watching it with, and where to watch it (files on your PC, on your NAS, or a web page). It runs on a Windows PC or in a container on a NAS. One person manages it; invited friends have their own access, with their own list.

> The user interface is in **Italian only**. The [English guide](docs/guide.en.md) translates every label you need.

![The list of anime in progress](docs/screenshots/lista.webp)

## Features

- **List** with five states, ratings, notes, rewatches, and separate progress for each group of friends. Three views, light and dark theme.
- **Italian details**: titles, synopsis and episode titles from AniList, Wikipedia and TMDB, falling back to English.
- **Your files**: recognises series, season and episode from file names, suggests the match and lets you confirm it. Shows missing episodes.
- **Playback** in the browser, on PC, phone and laptop; VLC as a fallback for formats the browser cannot play. The episode is marked as seen near the end, with an undo. In the player you choose audio language, subtitles, speed and volume, remembered for each series.
- **Access for friends**, by invitation: they browse the NAS catalogue, watch in the browser and keep their own list, ratings and notes. Episodes watched together move forward for both.
- **Renaming** with Italian episode titles, and **moving** watched episodes from the PC to the NAS, checked by hash.
- **New episodes**: badge, dedicated page and Windows notification.
- **Missing seasons** of the series you follow.
- **Films, TV series, cartoons and more** in their own section, with one card per series and data from TMDB. Extra folders are read-only unless you allow renaming files; home videos are never looked up online.
- **Yearly statistics.**
- **Two-way AniList sync.**
- **Import** from a list exported in MyAnimeList XML format.

| Grid, dark theme | Phone |
|---|---|
| ![Grid view](docs/screenshots/griglia-scura.webp) | <img src="docs/screenshots/telefono-griglia.webp" alt="Compact grid on a phone" width="260"> |

| Player in the browser | Home page of a guest |
|---|---|
| ![Player with the audio and subtitle menu](docs/screenshots/lettore.webp) | ![Home page of a guest](docs/screenshots/ospite-home.webp) |

## Requirements

- [Node.js](https://nodejs.org) 26 or later (TypeScript runs directly, SQLite is built in).
- Windows 10 or 11 for VLC, notifications and the Recycle Bin; [VLC](https://www.videolan.org) for playback on the PC.
- To watch in the browser on a computer: Chrome or Edge with **graphics acceleration turned on** and a graphics card that decodes HEVC. Without it, HEVC videos play sound on a black screen; H.264 ones still work.
- Optional: a free [TMDB](https://www.themoviedb.org/settings/api) key for Italian texts, an AniList account, a NAS with containers (tested on a QNAP, ARM 64-bit).

## Quick start

```powershell
git clone https://github.com/montagutiluca/AnimeListManager.git
cd AnimeListManager
npm ci
npm run build
npm start
```

Then open http://localhost:4777. To set your video folders, copy `.env.example` to `.env` and edit it.

Next steps, NAS setup and daily use: **[user guide](docs/guide.en.md)**.

## Your data

- Everything is in the `dati` folder: list, settings, daily backups. Git ignores it, together with `.env`.
- On a PC the app only answers on that computer. When it is open to the network, a password is required. Guests are off until you turn them on, and never see your notes, your ratings or file names.
- Only IDs and titles of anime, films and series (including what you search for) go to AniList, TMDB and Wikipedia. For new episodes it reads the public feeds of three web sites every 15 minutes. If you turn on AniList sync, it also sends states, episodes, rewatches and, if you choose so, ratings.
- The app does not download or host videos. The web sites it can link to are independent from this project: check that you may use them in your country.

## Development

`npm run verifica` checks types, tests, build and pages in a real browser (needs Edge or Chrome); `npm test` runs only the tests, `npm run check` only the types. Code, comments and the design documents ([1.0](PROGETTO.md), [2.0](PROGETTO-2.0.md)) are in Italian.

| Folder | Content |
|---|---|
| `server` | Fastify server and SQLite database |
| `web` | React interface |
| `aiutante` | helper that connects the PC to the app on the NAS |
| `nas` | containers and publishing to the NAS |
| `test` | automated tests |

## Credits and licence

Code under the [MIT licence](LICENSE). Data from [AniList](https://anilist.co), [TMDB](https://www.themoviedb.org), Wikipedia and [Fribb/anime-lists](https://github.com/Fribb/anime-lists). This product uses the TMDB API but is not endorsed or certified by TMDB. The logo character is inspired by a drawing by chemicalkirin. Covers and titles in the screenshots belong to their owners; the list, ratings and friends shown are made up.
