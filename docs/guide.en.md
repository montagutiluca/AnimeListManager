# User guide

[Italiano](guida.it.md) · **English** · [Back to README](../README.en.md)

The interface is in Italian. This guide gives the Italian label in **bold**, followed by its meaning. The [table of labels](#14-labels) at the end lists the main ones.

1. [Installing on a PC](#1-installing-on-a-pc)
2. [First steps](#2-first-steps)
3. [The list](#3-the-list)
4. [The details of an anime](#4-the-details-of-an-anime)
5. [Your files](#5-your-files)
6. [Watching an episode](#6-watching-an-episode)
7. [Renaming and moving files](#7-renaming-and-moving-files)
8. [New episodes and missing seasons](#8-new-episodes-and-missing-seasons)
9. [Statistics](#9-statistics)
10. [AniList sync](#10-anilist-sync)
11. [Installing on a NAS](#11-installing-on-a-nas)
12. [Phone](#12-phone)
13. [Backups and common problems](#13-backups-and-common-problems)
14. [Labels](#14-labels)
15. [Films, TV series and other videos](#15-films-tv-series-and-other-videos)
16. [Access for friends](#16-access-for-friends)
17. [What a guest sees](#17-what-a-guest-sees)

The screenshots show a demo list: ratings, friends and progress are made up.

## 1. Installing on a PC

1. Install [Node.js](https://nodejs.org) 26 or later and, to watch videos, [VLC](https://www.videolan.org).
2. Download the project and, from its folder, run:

   ```powershell
   npm ci
   npm run build
   ```

3. Copy `.env.example`, name the copy `.env` and write where you keep your videos. Skip this step if you have no files.

   | Line | Meaning | Label in the app |
   |---|---|---|
   | `ALM_PC_LOCALE` | the folder on the PC, for example `D:\Video` | Locale |
   | `ALM_PC_ARCHIVIO` | the archive folder, for example `\\NAS\Anime` | NAS |

4. Start with `npm start` and open <http://localhost:4777>. Double-clicking `Avvia.cmd` does the same. The app runs as long as its window is open.

If you have a NAS that can run containers, you can go straight to [section 11](#11-installing-on-a-nas).

## 2. First steps

**Fill the list.** There are two ways:

- **Aggiungi anime** (add anime): type the Japanese or English title, choose the state and press **Aggiungi**.
- **Impostazioni → Confronta con AnimeWorld** (settings, compare): load an XML file in MyAnimeList format, such as the one exported by AnimeWorld. You see the differences and choose what to copy; nothing is replaced on its own.

![Searching and adding an anime](screenshots/aggiungi.webp)

**Turn on Italian texts.** Open the settings (sliders icon), create the free TMDB key following the steps and paste it. Synopses and episode titles download by themselves.

![Settings](screenshots/impostazioni.webp)

**Add your friends** with **Amici**: names are enough. Then, in the details of each anime, say who you watch it with. If you like, a friend can have [their own access](#16-access-for-friends).

## 3. The list

![Anime in progress](screenshots/lista.webp)

- Choose the **state** at the top: **In corso** (watching), **Completati** (completed), **In pausa** (paused), **Droppati** (dropped), **Da guardare** (planning).
- **+1** marks the next episode as seen. You have a few seconds to press **Annulla** (undo).
- **▶** opens the next episode in the browser, from where you stopped. If the browser cannot play it, the app tells you why and, when possible, offers VLC.
- The dashes show how many released episodes you still have to watch.
- The yellow badge marks an episode that has just come out.
- You can filter by friend, genre and file location, and sort by new episodes or episodes left, among others. Active filters appear above the list: press one to remove it. The `/` key jumps to the search box.
- On a phone, filters are behind the **Filtri** button; friends, files, seasons, statistics, settings and theme are in the **Menu**.

The three buttons on the right switch between list, grid and compact grid. The sun or moon icon changes the theme.

![Grid view, dark theme](screenshots/griglia-scura.webp)

![Compact grid](screenshots/griglia-compatta.webp)

## 4. The details of an anime

Press an anime to open them.

![Details of an anime](screenshots/scheda.webp)

At the top you find the icons of the web sites, which search for the anime on each one, your progress, the button to watch and the fields: state, episode, rating, languages and notes. The rest is in closed sections that already show the essentials: press one to open it.

You can set several languages, including **Altra lingua sottotitolata** (another language with subtitles).

- **Episodi**: titles, plots and missing episodes; press a title to read the plot, ▶ to watch it.
- **Trama** (plot), **Stagioni e opere collegate** (seasons and related works).
- **Con chi e rewatch** (with whom, rewatches): friends, dates and other viewings.
- **File**: folders, renaming, moves. The line is red if something is missing.
- **Altro** (more): visibility to guests, corrections, delete.

In **Con chi e rewatch** and **Altro**:

- **Inizia un rewatch**: new progress that leaves the completed one untouched.
- **Segui anche con altri** (also watch with others): a second progress for the same series, for example with a friend.
- **Correggi titolo, sinossi o episodi** (fix title, synopsis or episodes): what you write by hand wins over automatic updates.

![Episodes and personal progress](screenshots/scheda-episodi.webp)

## 5. Your files

The app reads the folders at start-up, every 6 hours and when you press **Rileggi le cartelle** (read the folders again). Linking files does not change them.

![Matching files and anime](screenshots/file.webp)

1. Press **File**.
2. Under **Da confermare** (to confirm) check the suggestions: untick the wrong ones, or press **Cambia** (change).
3. Press **Conferma** (confirm). Episodes you add later are linked automatically.
4. **Senza proposta** (no suggestion) holds what was not recognised: choose the anime, or **Ignora** (ignore) if it is not one.

Common names are recognised: `Title - 04`, `Title - 2x06`, `Title S02E06`, `Title_Ep_11_SUB_ITA`, and subfolders such as `Season 02` or `Stagione 02`.

In the details, **Episodi** shows the files you have and, in red, the missing ones.

A file can hold several episodes, like `Series - 65-66 - Title`. Watching it to the end marks all of its episodes.

In the list, a red **!** next to **NAS** or **Locale** (this PC) means the series has ended but you are missing some episodes: hover over it to see which. To list them all: **Dove → Con episodi mancanti** (where, with missing episodes).

![Files of a series](screenshots/scheda-file.webp)

## 6. Watching an episode

Videos open **in the browser**, on every device. Near the end (90%) the episode is marked as seen; if you stop earlier, next time you resume from there, even if you started it in VLC.

**Apri in VLC** (open in VLC) is the fallback for what the browser cannot play: a format it does not support, or a file that is only on the PC. VLC needs no configuration. With the app on a NAS, each computer asks once where to open it; you can change it in the settings.

- **On the PC at home**: it needs the [helper](#connecting-the-pc). It also opens files that are only on the PC.
- **On this computer**: for a laptop, also away from home. A small file is downloaded and opens the video in VLC. Files on the NAS only.

![Player in the browser](screenshots/lettore.webp)

The sliders button opens the player menu:

- **Audio**: the language, if the file has more than one. The video resumes from the same point.
- **Sottotitoli** (subtitles): the ones inside the file, in three sizes. The **CC** button turns them on and off. If you listen in Italian and the file has a signs-only track, it appears by itself.
- **Velocità** (speed): 1×, 1.25×, 1.5× or 2×.

Audio, subtitles, speed and volume are remembered for each series; on a phone you set the volume with its own buttons. On the keyboard: space (pause), arrows (10 seconds back or forward), F (full screen), C (subtitles), M (mute), N (next episode).

**Next episode.** The button is always in the bar, on the right; when an episode ends you also find it in the middle of the video.

- If it is dimmed, press it to read why: last episode, not released yet, not on the NAS yet, only on the PC at home, or a format the browser cannot play.
- The episode is marked as seen before moving on. If you skip it without watching the final part it is not marked, and the player tells you.
- **A fine episodio → Passa da solo al successivo** (when an episode ends, go to the next one), in the player menu, starts it after 8 seconds. It is off at first and applies to the browser where you choose it.

> **On a computer, graphics acceleration must be on.** In Chrome or Edge: **Settings → System**, then restart the browser. Without it, HEVC videos play sound on a black screen. This applies to guests too.

The browser plays MP4 and MKV with H.264, HEVC or AV1 video and AAC audio, if the device supports them. Other formats (AVI, AC3 audio) and subtitles made of images need VLC.

**Converting files.** [VideoOptimizer](https://github.com/montagutiluca/VideoOptimizer) prepares videos for both the TV and the browser. If you set `cartella_app` in its `config.json` to the app's `dati` folder, it also delivers the list of files to fix and of their languages: the list then shows **Non nel browser** (not in the browser) or **Muto nel browser** (silent in the browser), and the details warn you when the languages you set do not match the files.

**From a web site**: if you open a new episode from its link, when you come back the app asks whether you have seen it.

## 7. Renaming and moving files

**Rinomina i file** (rename the files), in the details, adds the number and the Italian title of the episode. You see a preview, can correct every name and can undo the last renaming. If you linked a single file to a different episode from the one in its name, it also suggests the right number. An existing file is never replaced.

A recap or special without a number of its own takes an **R** after the number of the episode before it: `Series - 1x13R - The recap`. You can play it from the details, in its place among the episodes, and it is marked as watched like them; the number of episodes of the series does not change.

![Renaming preview](screenshots/rinomina.webp)

**Sposta sul NAS…** (move to the NAS) archives the watched episodes that are on the PC. You confirm the folder once per series; after that, if you wish, episodes watched in VLC move by themselves after 5 minutes. The app copies the file, checks that the copy is identical and only then puts the original in the Recycle Bin. With **Sposta anche gli episodi non ancora visti** (also move the episodes not watched yet) they all go at once, so you can watch them away from home: they stay unwatched.

To follow every move at once open **File**: at the top, **Spostamenti sul NAS** (moves to the NAS) shows for each series how many episodes have arrived, the one being copied, those waiting and those that stopped and can be retried. Finished ones stay listed for 12 hours and can still be undone.

![Moving watched episodes](screenshots/sposta-sul-nas.webp)

### Tidying the folders on the NAS

**File → Riordina le cartelle…** puts every series in the same order:

| Series | Where the files go |
|---|---|
| Several seasons | `Series/Stagione 02/Series - 2x01 - Title` |
| One season only | `Series/Series - 01 - Title` |
| Films, OVAs and specials | `Series/Film e OAV` |

Parts of the same season stay together and the numbering continues. You do one series at a time: you see every name before and after, you can change the series name, change the season of each entry or leave it where it is, and nothing moves until you confirm. Subtitles and companion files follow their video; links and watched episodes stay the same. **Annulla** (Undo) puts the files back.

**Da decidere** (To decide) holds the series the app cannot sort by itself: sagas, folders with a name of their own, different series in the same folder. Check the proposal before confirming.

When a second season arrives for a series that had only one, **Sposta sul NAS…** offers to tidy the first one too: it goes into `Stagione 01`, with names like `1x01`. You can untick it.

## 8. New episodes and missing seasons

**Novità** (news) lists the episodes released in the last 7 days for the series in progress. It follows the language set in the details: with ITA you only see dubbed episodes. If you connect the PC, you also get a Windows notification.

![New episodes](screenshots/novita.webp)

**Stagioni** (seasons) shows sequels and films of your series that are not in your list yet. **Ignora** hides the ones you do not care about.

![Missing seasons](screenshots/stagioni.webp)

## 9. Statistics

**Statistiche**: finished anime, episodes, hours, ratings and genres, in total or by year. Series watched before using the app have no date: you can set the year here or in the details.

![Statistics](screenshots/statistiche.webp)

## 10. AniList sync

It keeps the two lists the same: an episode marked on one side also reaches the other.

1. Open the settings, press **Apri AniList** (open AniList), follow the link and authorise the app.
2. Copy the code you get and paste it into the app. **Do not give it to anyone**: it allows changes to your profile.

   ![Connecting the profile](screenshots/anilist-collega.webp)

3. Press **Mostra che cosa cambia** (show what changes). Nothing is written to AniList until you start.
4. Choose whether to send ratings (**Sincronizza anche i voti**) and whether new entries are private (**Voci private**), then press **Avvia la sincronizzazione** (start the sync).

   ![Preview of the first upload](screenshots/anilist-anteprima.webp)

Good to know:

- On the first upload, where data differ the app's list wins.
- AniList accepts few requests per minute: with hundreds of anime the first upload can take half an hour.
- Afterwards, changes in the app leave within a minute; changes on AniList arrive within 15 minutes, or at once with **Sincronizza ora** (sync now).
- If you change the same anime on both sides, the app wins.
- Deletions never cross over by themselves: the app asks you what to do.
- Friends, notes, dates, files and links are not sent.
- The code lasts one year, then has to be renewed.

The connection uses the AniList application registered for this project. To use your own, create it in the [AniList settings](https://anilist.co/settings/developer) with redirect URL `https://anilist.co/api/v2/oauth/pin` and change `CLIENT` in `server/sincro.ts`.

## 11. Installing on a NAS

This keeps the app always on and reachable from every device. The steps are for QNAP with Container Station; elsewhere, change the paths in `nas/compose.yml`.

1. In the `.env` file on the PC write `ALM_INDIRIZZO` (address of the app, for example `http://192.168.1.10:4777`), `ALM_CONDIVISA` (shared folder of the containers) and, for access from outside, `ALM_DOMINIO` (domain).
2. On the PC run `npm run nas`: it checks the app (needs Edge or Chrome), builds it and copies it to the NAS. If a check fails, nothing is copied. The first time it also copies your list, if you have one.
3. Copy `nas/compose.yml` to `nas/compose.mio.yml` (ignored by git), replace address, domain and video folder, then paste it into **Container Station → Applications → Create**. If you do not need access from outside, remove the `https` service.
4. Open the address of the app. To create the password you need the code written in the logs of the `anime-list-manager` container.

To update: `npm run nas`, then restart the container. If the configuration (`compose`) changes, a restart is not enough: paste it again in **Container Station → Applications → anime-list-manager → Recreate**.

> After this, the list that counts is the one on the NAS. `npm run nas -- --dati` replaces it with the one on the PC: use it only to restore.

### Connecting the PC

The **helper** (*aiutante*) lets the app on the NAS open VLC, show notifications and see the files that are only on the PC.

1. In the app: settings, section **Collegamento con il PC**, press **Crea un codice** (create a code).
2. On the PC, in the project folder: `npm run aiutante`, then enter the code.

It can start with Windows. The PC calls the NAS, so no port is opened on the PC. To remove it: `npm run aiutante -- rimuovi`.

### Access from outside

You need a domain, a free one (DDNS) is fine, that points to your connection. The second container gets the https certificate by itself. On the router, forward:

| External port | To the NAS |
|---|---|
| 4777 | 8443 |
| 80 | 8081 (needed for the certificate) |

Do not forward port 4777 to 4777: that one is not encrypted. Never expose the administration page of the NAS.

## 12. Phone

Open the https address of the app and choose **Add to Home screen** in the browser menu. Videos open in the app; for formats the phone cannot play there is **Apri in VLC** (open in VLC).

<p>
<img src="screenshots/telefono-lista.webp" alt="List on a phone" width="250">
<img src="screenshots/telefono-scheda.webp" alt="Details on a phone" width="250">
<img src="screenshots/telefono-griglia.webp" alt="Compact grid on a phone" width="250">
</p>

## 13. Backups and common problems

Every day the app copies the list to `dati/backup` and keeps the last 14 copies. To restore one: stop the app, put the copy in place of `dati/anime.db`, delete `anime.db-wal` and `anime.db-shm` if present, start again.

| Problem | What to do |
|---|---|
| Error 502 right after restarting the NAS | The app is still starting: try again in a minute |
| "Il PC di casa è spento, oppure l'aiutante è chiuso" (the PC is off or the helper is closed) | Turn the PC on, or run `npm run aiutante` |
| Sound but no picture | The video is HEVC and that computer cannot decode it. In Chrome or Edge: **Settings → System**, turn on graphics acceleration and restart the browser. Edge may also ask for "HEVC Video Extensions" from the Microsoft Store. A very old graphics card is not enough |
| Video plays without sound | The browser cannot read that audio format: use VLC, or convert the file |
| A language or subtitle is greyed out in the player | The browser cannot read that track: use VLC, or convert the file |
| A guest forgot the password | **Amici → Nuovo invito** (new invitation): their list is kept |
| "Troppi tentativi" (too many attempts) | Wait for the time shown. From home you can get in even while someone is trying from outside |
| VLC not found | Write its path in `.env` with `ALM_VLC` |
| Forgotten password | Start the container once with `ALM_AZZERA_PASSWORD: "si"`, then remove the line |
| A series shows the wrong episodes | In the details, **Correggi titolo, sinossi o episodi**: give the TMDB page and the first episode |
| Italian episode titles are missing | **Rinomina i file → Titoli degli episodi in italiano**: paste a list, one `1. Title` per line |

## 14. Labels

| Italian | English |
|---|---|
| Impostazioni | Settings |
| Novità | New episodes |
| Amici | Friends |
| File | Your files |
| Stagioni | Missing seasons |
| Statistiche | Statistics |
| Confronta | Compare and import |
| Aggiungi anime | Add anime |
| Con chi, Genere, Dove | With whom, Genre, Where |
| Ordina per | Sort by |
| Guarda, Riprendi | Watch, Resume |
| Segna visto | Mark as seen |
| Voto, Note | Rating, Notes |
| Salva, Annulla, Chiudi | Save, Undo or Cancel, Close |
| Elimina dalla lista | Delete from the list |
| Ospite, Amministratore | Guest, Administrator |
| Attiva accesso, Nuovo invito, Blocca | Give access, New invitation, Block |
| Vedi come ospite | View as a guest |
| Solo cartelli | Signs only |
| Piccoli, Medi, Grandi | Small, Medium, Large |

## 15. Films, TV series and other videos

Next to the anime there is the **Altri video** (other videos) section: films, TV series, cartoons, shows, documentaries and home videos. State, rating, notes, friends and player work as for anime. These titles never go to AniList and have separate statistics.

![The other videos section](screenshots/altri-lista.webp)

**Folders.** Besides the anime folder, the app can read other folders. By default it never changes them. List them in `ALM_ALTRI`: in `nas/compose.yml`, together with the volumes, if the app runs on a NAS; in `.env` if it runs on the PC. After changing the compose file, recreate the application in Container Station: a restart is not enough. If you use the helper, restart it after updating.

**Adding what you already have.**

1. In **Altri video** press **Abbina i file** (match the files), then **Cerca i dati** (look up the data). Italian title, cover and plot come from TMDB: you need the key, in the settings.
2. In **Pronti** (ready) go through the list, untick what is wrong and press **Conferma** (confirm).
3. In **Da controllare** (to check) tick the right suggestions; for the others press **Scegli** (choose) and search for the title.
4. In **Senza dati** (no data) search yourself, or add the title using the file name.
5. Anime found in these folders go to the anime list. **Più tardi** (later) and **Ignora** (ignore) set the others aside.

![Confirming the matches](screenshots/altri-abbina.webp)

New titles start as **Da guardare** (to watch). To mark the ones you have already seen: **Seleziona** (select), pick the titles, then **Completati** (completed) and **Applica** (apply). You can undo it.

![Selecting several titles](screenshots/altri-selezione.webp)

**Series.** One card holds all the seasons, with episodes numbered 1x01, 1x02. The red **!** shows missing episodes. New episodes in the same folder are linked automatically.

![Seasons and episodes of a series](screenshots/altri-scheda.webp)

**Versions.** If you have several files of a film, they stay on the same card: you choose which one to watch.

**Renaming.** To allow it, list the folders in `ALM_ALTRI_SCRIVI`, for example `Film,Telefilm`. If the app runs on a NAS, also remove `:ro` from their volumes and recreate the application in Container Station: a restart is not enough. Then open **File** in the details and press **Rinomina i file** (rename the files).

- Series become `Series - 5x01 - Title`, films `Title (year)`. Names already in order do not change.
- Titles already in the names stay. If TMDB has a different one, you can pick it.
- **Dividi in cartelle di stagione** (split into season folders) moves loose files to `Stagione 01`, `Stagione 02`… and renames folders such as `Serie 04` to `Stagione 04`.
- You see a preview and can undo the last renaming. No file is ever replaced. Specials and home videos are not renamed automatically.

![Renaming a series and splitting it into seasons](screenshots/altri-rinomina.webp)

**Specials between two episodes.** A TV film or a special can take its place in the chronology of a series. It is marked as watched, resumed and followed by the next one like an episode, but it does not change the number of episodes of the series.

1. Rename the file by hand, for example in File Explorer: write `(S1)` after the number of the episode **that follows it**. `Series - 4x15 (S1) - Title` comes before 4x15.
2. If there are more in the same spot, use `(S2)`, `(S3)` in viewing order.
3. Put the file in the folder of that season.
4. In **Altri video** open **Abbina i file** (match the files) and press **Rileggi le cartelle** (read the folders again).

In the details you find it among the episodes, with its own play button. A prologue can also be named `1x00`: it appears at the start of the season. Guests see specials in the same spot, as boxes `S1`, `S2`…

**Editing by hand.** At the bottom of the card, **Modifica i dati** (edit the data) changes title, type, year, cover, plot and episodes per season. For something that is not among your files use **Aggiungi film o serie** (add film or series).

**Home videos.** Videos in the `Amatoriali` folder, and in the folders listed in `ALM_PRIVATE`, appear with their file name and are never looked up online.

**Formats.** Disc images (ISO) count as present but do not open from the app. AVI files open only in VLC.

**On the phone** the section is the same; the small ticked square starts the selection.

<img src="screenshots/telefono-altri.webp" alt="Other videos on a phone" width="250">

## 16. Access for friends

A friend can enter the app with a name and password, watch the videos on your NAS from the browser and keep their own list. The app must run on the NAS, with [access from outside](#access-from-outside).

**Turning it on.** Add `ALM_OSPITI: "si"` to the container configuration and recreate the application. Without this line no guest can enter.

**Inviting.**

1. Open the app from its https address and press **Amici** (friends).
2. Next to the name press **Attiva accesso** (give access): a link appears.
3. Copy it and send it privately. It lasts 7 days and works once: whoever opens it chooses their own password, which you never see.

![Friends and access](screenshots/amici.webp)

- **Blocca** (block) signs them out of every device; their list is kept.
- **Nuovo invito** (new invitation) also helps when they forget the password.
- **Elimina** (delete) removes the friend with their list, ratings and notes.

**What they see.** Only titles in your list that have files on the NAS. Never your notes, your ratings, file names or home videos. In the same window you can turn off whole types, choose how many guests can watch at once and try it with **Vedi come ospite** (view as a guest). You can hide a single title from its details.

**Together.** If you choose a friend under **Con chi lo guardi** (who you watch it with), the episodes you mark also count for them. For those titles you see which episode they are on and their rating; the rest of their list and their notes do not appear in the app.

> Videos go out through your connection: quality depends on your upload speed. Share only what you have the right to share.

## 17. What a guest sees

On the entry page they choose **Ospite** (guest) and enter their name and password.

![Entry page](screenshots/accesso.webp)

- **Home**: resume where you left off, titles to watch together, latest arrivals.
- **Search**: typing in Home opens the catalogue already filtered. Catalogo and La mia lista share the same filters (type, genre, language, order); on a phone they are behind the **Filtri** button. They survive a reload and the Back button.
- **Catalogo** (catalogue): everything they can watch. **Da guardare** adds a title to their list; once it is there, the same button shows its state and asks whether to remove it. The title or the image opens the details.
- **La mia lista** (my list): their own states, ratings and notes. The bin removes a title, after a confirmation. If added again, it returns to **Da guardare** with its episode, rating and notes; a completed one starts over. Shared titles stay where they were.
- **Insieme** (together): shared titles and where each of you is. If they missed an episode marked together, they press **Non l'ho visto** (I haven't seen it).
- **Profilo** (the initial at the top): change the password or sign out.

![Home page of a guest](screenshots/ospite-home.webp)

![Details of a title for a guest](screenshots/ospite-scheda.webp)

The player is the same, without VLC: on a computer, [graphics acceleration must be on](#6-watching-an-episode). One video at a time: opening one on the phone stops the one on the computer. Near the end the episode is marked as seen.

<p>
<img src="screenshots/telefono-ospite.webp" alt="Guest home page on a phone" width="250">
<img src="screenshots/telefono-lettore.webp" alt="Player on a phone, with its menu open" width="250">
</p>
