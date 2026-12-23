# User guide

**English** · [Italiano](guida.it.md) · [Back to README](../README.md)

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
- **Confronta** (compare): load an XML file in MyAnimeList format, such as the one exported by AnimeWorld. You see the differences and choose what to copy; nothing is replaced on its own.

![Searching and adding an anime](screenshots/aggiungi.webp)

**Turn on Italian texts.** Open the settings (sliders icon), create the free TMDB key following the steps and paste it. Synopses and episode titles download by themselves.

![Settings](screenshots/impostazioni.webp)

**Add your friends** with **Amici**: names are enough. Then, in the details of each anime, say who you watch it with.

## 3. The list

![Anime in progress](screenshots/lista.webp)

- Choose the **state** at the top: **In corso** (watching), **Completati** (completed), **In pausa** (paused), **Droppati** (dropped), **Da guardare** (planning).
- **+1** marks the next episode as seen. You have a few seconds to press **Annulla** (undo).
- **▶** opens the next episode. If you have no file but saved a link, it opens the web page.
- The dashes show how many released episodes you still have to watch.
- The yellow badge marks an episode that has just come out.
- You can filter by friend, genre and file location, and sort by new episodes or episodes left, among others. The `/` key jumps to the search box.

The three buttons on the right switch between list, grid and compact grid. The sun or moon icon changes the theme.

![Grid view, dark theme](screenshots/griglia-scura.webp)

![Compact grid](screenshots/griglia-compatta.webp)

## 4. The details of an anime

Press an anime to open them.

![Details of an anime](screenshots/scheda.webp)

- **Dove guardarlo** (where to watch): next episode, list of files, links to web pages.
- **Episodi**: titles and plots; press a title to read the plot. The next episode is at the top.
- **La tua visione** (your progress): state, episode, rating, language, friends and notes.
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

In the details, **Scegli un episodio** (choose an episode) shows the files you have: the ones already seen are darker, the missing ones are red.

![Files of a series](screenshots/scheda-file.webp)

## 6. Watching an episode

**On the PC that runs the app**, ▶ opens VLC. Near the end (90%) the episode is marked as seen; if you stop earlier, next time you resume from there. VLC needs no configuration.

**With the app on a NAS**, each computer chooses once where to play videos. You can change it in the settings.

![Choosing between browser and VLC](screenshots/dove-guardare.webp)

- **Qui, nel browser** (here, in the browser): for a laptop and away from home. Works with files on the NAS.
- **In VLC**: for the PC at home. It needs the [helper](#connecting-the-pc).

![Player in the browser](screenshots/lettore.webp)

In the player, use space (pause), the arrows (10 seconds back or forward) and F (full screen). The browser plays MP4 and MKV with H.264, HEVC or AV1 video and AAC audio, if the device supports them. For other formats (AVI, AC3 audio) the app offers VLC.

**From a web site**: if you open the next episode from a saved link, when you come back the app asks whether you have seen it.

## 7. Renaming and moving files

**Rinomina i file** (rename the files), in the details, adds the number and the Italian title of the episode. You see a preview, can correct every name and can undo the last renaming. An existing file is never replaced.

![Renaming preview](screenshots/rinomina.webp)

**Sposta sul NAS…** (move to the NAS) archives the watched episodes that are on the PC. You confirm the folder once per series; after that, if you wish, episodes watched in VLC move by themselves after 5 minutes. The app copies the file, checks that the copy is identical and only then puts the original in the Recycle Bin.

![Moving watched episodes](screenshots/sposta-sul-nas.webp)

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
2. On the PC run `npm run nas`: it builds the app and copies it to the NAS. The first time it also copies your list, if you have one.
3. Copy `nas/compose.yml` to `nas/compose.mio.yml` (ignored by git), replace address, domain and video folder, then paste it into **Container Station → Applications → Create**. If you do not need access from outside, remove the `https` service.
4. Open the address of the app. To create the password you need the code written in the logs of the `anime-list-manager` container.

To update: `npm run nas`, then restart the container.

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
| Video plays without sound | The browser cannot read that audio format: use VLC |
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
