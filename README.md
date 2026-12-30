<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="logo/zibellino/zibellino-marchio-scuro.svg"><img src="logo/zibellino/zibellino-marchio-chiaro.svg" alt="Anime List Manager" width="420"></picture></p>

**Italiano** · [English](README.en.md)

Una lista di anime personale, che tieni in casa tua: che cosa hai visto, a che episodio sei, con chi lo guardi e dove trovarlo (file sul PC, sul NAS o pagina web). Funziona su un PC Windows o in un contenitore su un NAS. La gestisce una persona; gli amici invitati hanno un accesso loro, con la propria lista.

![La lista degli anime in corso](docs/screenshots/lista.webp)

## Che cosa fa

- **Lista** con cinque stati, voti, note, rewatch e un avanzamento separato per ogni gruppo di amici. Tre viste, tema chiaro e scuro.
- **Schede in italiano**: titoli, sinossi ed episodi da AniList, Wikipedia e TMDB; dove manca l'italiano resta l'inglese.
- **I tuoi file**: riconosce serie, stagione ed episodio dal nome, propone l'abbinamento e aspetta la tua conferma. Segnala gli episodi mancanti.
- **Riproduzione** nel browser, su PC, telefono e portatile; VLC di riserva per i formati che il browser non legge. L'episodio si segna visto verso la fine, e si può annullare. Nel lettore scegli lingua dell'audio, sottotitoli, velocità e volume, ricordati per ogni serie.
- **Accesso per gli amici**, su invito: sfogliano il catalogo del NAS, guardano dal browser e tengono lista, voti e note propri. Gli episodi visti insieme avanzano per tutti e due.
- **Rinomina** con i titoli italiani degli episodi e **spostamento** di quelli visti dal PC al NAS, con controllo della copia.
- **Nuovi episodi**: etichetta, pagina dedicata e notifica di Windows.
- **Stagioni che mancano** alle serie che segui.
- **Film, telefilm, cartoni e altro** in una sezione a parte, con una scheda per serie e i dati di TMDB. Le cartelle aggiuntive sono in sola lettura, a meno di permettere la rinomina dei file; i video di casa non vengono mai cercati su internet.
- **Statistiche** per anno.
- **Sincronizzazione con AniList** nei due versi.
- **Importazione** di una lista esportata in formato XML di MyAnimeList.

| Griglia, tema scuro | Telefono |
|---|---|
| ![Vista a griglia](docs/screenshots/griglia-scura.webp) | <img src="docs/screenshots/telefono-griglia.webp" alt="Griglia compatta sul telefono" width="260"> |

| Lettore nel browser | Home di un ospite |
|---|---|
| ![Lettore con il menu di audio e sottotitoli](docs/screenshots/lettore.webp) | ![Home di un ospite](docs/screenshots/ospite-home.webp) |

## Che cosa serve

- [Node.js](https://nodejs.org) 26 o successivo (esegue TypeScript direttamente e contiene già SQLite).
- Windows 10 o 11 per VLC, notifiche e Cestino; [VLC](https://www.videolan.org) per guardare i video sul PC.
- Per guardare nel browser da un computer: Chrome o Edge con l'**accelerazione grafica attiva** e una scheda video che legga l'HEVC. Senza, i video HEVC si sentono ma lo schermo resta nero; quelli in H.264 si vedono comunque.
- Facoltativi: una chiave gratuita di [TMDB](https://www.themoviedb.org/settings/api) per i testi in italiano, un profilo AniList, un NAS con i contenitori (provato su un QNAP ARM a 64 bit).

## Per iniziare

```powershell
git clone https://github.com/montagutiluca/AnimeListManager.git
cd AnimeListManager
npm ci
npm run build
npm start
```

Poi apri http://localhost:4777. Per indicare le cartelle dei video, copia `.env.example` in `.env` e modificalo.

Primi passi, installazione sul NAS e uso di tutti i giorni: **[guida d'uso](docs/guida.it.md)**.

## I tuoi dati

- Sta tutto nella cartella `dati`: lista, impostazioni, copie giornaliere. Git la ignora, insieme a `.env`.
- Sul PC l'app risponde solo a quel computer. Quando è aperta alla rete la password è obbligatoria. Gli ospiti sono spenti finché non li attivi, e non vedono mai le tue note, i tuoi voti o i nomi dei file.
- Verso AniList, TMDB e Wikipedia partono solo ID e titoli di anime, film e serie, comprese le ricerche. Per i nuovi episodi legge ogni 15 minuti gli elenchi pubblici di tre siti. Se attivi la sincronizzazione, ad AniList arrivano anche stati, episodi, rewatch e, se vuoi, i voti.
- L'app non scarica e non ospita video. I siti a cui può rimandare sono indipendenti da questo progetto: verifica di poterli usare nel tuo Paese.

## Sviluppo

`npm run verifica` controlla tipi, prove, compilazione e pagine nel browser (serve Edge o Chrome); `npm test` esegue solo le prove, `npm run check` solo i tipi. Che cosa guardare a mano: [docs/prove-a-mano.md](docs/prove-a-mano.md). Le scelte di progetto sono in [PROGETTO.md](PROGETTO.md) e, per la versione 2, in [PROGETTO-2.0.md](PROGETTO-2.0.md).

| Cartella | Contenuto |
|---|---|
| `server` | server Fastify e database SQLite |
| `web` | interfaccia React |
| `aiutante` | programma che collega il PC all'app sul NAS |
| `nas` | contenitori e pubblicazione sul NAS |
| `test` | prove automatiche |

## Crediti e licenza

Codice con [licenza MIT](LICENSE). Dati da [AniList](https://anilist.co), [TMDB](https://www.themoviedb.org), Wikipedia e [Fribb/anime-lists](https://github.com/Fribb/anime-lists). Questo prodotto usa l'API di TMDB ma non è approvato né certificato da TMDB. Il personaggio del logo è ispirato a un disegno di chemicalkirin. Copertine e titoli negli screenshot appartengono ai rispettivi proprietari; lista, voti e amici mostrati sono inventati.
