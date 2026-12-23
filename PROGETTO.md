# Anime List Manager: bozza di progetto

Aggiornato il 23 dicembre 2026 con le decisioni prese.

## 1. Obiettivo

Un'applicazione locale, per un solo utente, che risponde a quattro domande:

1. Che cosa ho visto, sto vedendo o voglio vedere?
2. A che episodio sono, e con chi lo sto guardando?
3. Dove lo guardo: file sul NAS o pagina web?
4. È uscito qualcosa di nuovo tra le serie che seguo?

**Fuori dal progetto:** il download automatico dei video dai siti. L'app apre la pagina della serie nel browser; scaricare resta un'azione manuale. I file già presenti sul NAS vengono indicizzati e aperti.

## 2. Fonti verificate

Prove eseguite il 20/12/2026.

| Fonte | Esito | Uso nell'app |
|---|---|---|
| AniList API | Funziona senza account né chiave. Limite rilevato: 30 richieste al minuto | Titoli, copertine, stato, numero episodi, relazioni tra stagioni, calendario uscite |
| TMDB | Titoli e trame degli episodi in italiano presenti (provato su Frieren). L'API richiede una chiave gratuita | Sinossi ed episodi in italiano |
| Fribb/anime-lists | File pubblico che collega gli ID AniList, MAL, TMDB e TVDB, con la stagione | Passare da AniList a TMDB |
| RSS AnimeWorld | `/rss`: ultimi **15** episodi, con numero, flag doppiaggio e link alla serie | Alert |
| RSS AnimeSaturn | `/rss/episodes`: ultimi **60** episodi. Esiste anche `/rss/anime` | Alert |
| AnimeUnity | Nessun RSS pubblico diretto trovato, ma la home contiene dati strutturati con ID MAL e AniList | Alert, fonte più fragile |
| Pagine serie AnimeWorld e AnimeSaturn | Contengono i link a MAL e AniList (provata una serie per sito) | Abbinamento per ID, non per titolo |
| Telegram AnimeWorld | L'anteprima pubblica mostra solo il messaggio di benvenuto | Non utile |
| Telegram AnimeSaturn | Canale diventato privato | Non utile |
| Jikan (API non ufficiale di MAL) | Non raggiungibile durante la prova | Non usarla |
| AnimeClick | Blocca l'accesso automatico (403) | Non usarla |

### Conseguenze

- **AniList è il catalogo principale.** Il suo ID identifica ogni anime; l'ID MAL viene salvato accanto.
- **Non serve creare un API Client su AniList.** Serve solo per leggere o scrivere una lista privata: eventuale sincronizzazione futura.
- **Gli alert si basano sugli RSS, non su Telegram.**
- **L'italiano non coprirà tutto.** Circa 8.300 delle 21.000 voci con ID AniList hanno un ID TMDB (il totale comprende OVA, corti e speciali). Dove manca, resta il testo inglese di AniList, segnalato come tale e modificabile a mano.

### Nomi dei file

Nomi dei file da riconoscere nella fase 2:

- NAS: `Titolo - 04 - Titolo episodio`, `Titolo - 2x06 - ...`, `Titolo - Ep 8 - ...`, `Lesson 30`
- `D:\Video`: `TenseiShitaDaiseijo..._Ep_11_SUB_ITA`. È il titolo romaji senza spazi, quindi confrontabile con quello di AnimeWorld
- Sottocartelle per stagione (`Stagione 02`, `Serie 03`) oppure per saga (One Piece, Naruto), che non corrispondono alle stagioni di AniList
- Contenuti che non sono anime (Winx, The Sandman, film): servirà una voce "Ignora"

## 3. Scelte di fondo

### Stato e posizione dei file sono due cose diverse

- **Stato di visione** (come su AnimeWorld): In corso, Completati, In pausa, Droppati, Da guardare.
- **Posizione dei file:** In locale (`D:\Video`, scaricati durante la visione), Archiviato (`\\NAS\Anime`), solo Web. Un anime può averne più di una.

### L'avanzamento appartiene alla visione, non all'anime

Lo stesso anime può essere all'episodio 12 da solo e all'episodio 5 con un amico. Ogni **visione** ha partecipanti, stato ed episodio corrente propri. Un **rewatch** è una nuova visione: il suo avanzamento non tocca quello della prima, che resta completata.

### Le stagioni sono voci separate, raggruppate in una serie

AniList e MAL trattano ogni stagione come un anime distinto. L'app le raggruppa in una **Serie** usando le relazioni prequel/sequel. TMDB a volte numera le stagioni diversamente, quindi l'abbinamento deve essere correggibile a mano.

## 4. Modello dati

```
Serie 1─n Anime (una stagione, film o OVA; ID AniList, MAL, TMDB)
Anime 1─n Episodio (numero, titolo IT/EN, trama, data di uscita)
Anime 1─n Fonte (tipo: nas | animeworld | animeunity | animesaturn | altro;
                 percorso o URL; lingua: sub | dub)
Fonte 1─n File (solo NAS: percorso, episodio, durata)
Anime 1─n Visione (stato, episodio corrente, voto, date, note, rewatch, lingua)
Visione n─n Amico
Anime 1─n Avviso (episodio, fonte, data, letto)
```

Ogni campo modificato a mano viene protetto dagli aggiornamenti automatici.

## 5. Architettura

```
Browser (React) ── localhost ── Server Node.js ── SQLite (un solo file)
                                   ├─ AniList, TMDB, RSS
                                   ├─ scansione cartelle del NAS
                                   └─ avvio di VLC o Esplora file
```

| Parte | Scelta | Motivo |
|---|---|---|
| Linguaggio | TypeScript ovunque | Un solo linguaggio; Node 26 è già installato |
| Server | Fastify | Leggero |
| Dati | SQLite | Nessun servizio da gestire; il backup è la copia di un file |
| Interfaccia | React, Vite, CSS semplice | Adatti a una lista con filtri in stile Kenmei, con poche dipendenze |
| Video | VLC, già installato | Legge MKV e sottotitoli, cosa che il browser non garantisce |

**Perché un server locale:** una pagina web non può aprire un percorso `\\NAS\...` né avviare VLC. Lo fa il server, che quindi deve girare sul PC da cui guardi. Resta in ascolto solo su `localhost` e apre esclusivamente file dentro le cartelle configurate.

**In futuro sul QNAP:** il server può girare in un container (Container Station). Percorsi, porta e cartella dati sono quindi configurabili. Due cose cambieranno: dal NAS non si può avviare VLC sul PC, quindi servirà un altro modo di aprire i video; e per l'accesso remoto serve una VPN o un login, perché l'app non ha autenticazione.

## 6. Interfaccia

1. **Lista** (pagina principale, stile Kenmei): copertina, titolo, ultima visione, amici, voto, stato, avanzamento `Ep. 8 / 12` con trattini e `+N` per gli episodi usciti e non visti. Pulsanti rapidi **+1** e **Guarda**. Vista lista o griglia.
   Filtri: stato, con chi, disponibilità, sub/dub, genere, stagione.
2. **Scheda anime:** titoli, sinossi, episodi, stagioni collegate, fonti, visioni.
3. **Novità:** nuovi episodi delle serie seguite, con link diretto.
4. **Amici:** elenco e, per ciascuno, che cosa state guardando insieme.
5. **Impostazioni:** cartelle NAS, chiave TMDB, domini dei siti, importazione, backup.

I domini dei siti cambiano spesso: saranno impostazioni, e i link salveranno il percorso separato dal dominio. Così un cambio si corregge in un solo punto.

## 7. Realizzazione per fasi

Ogni fase produce qualcosa di utilizzabile.

### Fase 1: lista utilizzabile (realizzata il 20/12/2026)
- Ricerca su AniList e aggiunta di un anime
- Importazione del file XML MyAnimeList, che AnimeWorld permette di scaricare
- Lista con filtri, stati, voto e pulsante +1
- Amici e visioni

**Fatta quando:** la tua lista AnimeWorld è importata e la usi per segnare gli episodi.

### Fase 2: NAS e link web (realizzata il 20/12/2026)
- Scansione in sola lettura di `D:\Video` e del NAS
- Proposta di abbinamento cartella → anime, **sempre con tua conferma**
- Riconoscimento del numero di episodio dal nome del file
- Pulsante Guarda: prossimo episodio in VLC, cartella o pagina web

Come funziona:
- I file si raggruppano per cartella, nome e stagione; speciali e OAV restano separati. Il gruppo si abbina a un anime; se la numerazione continua in più voci AniList, gli episodi si dividono tra quelle.
- Un abbinamento confermato vale anche per gli episodi che arrivano dopo. Le cartelle si rileggono all'avvio, ogni 6 ore e dal pulsante "Rileggi le cartelle".
- Se il NAS è spento resta valido l'ultimo elenco letto.
- I link salvano il percorso separato dal dominio: incollando un link con un dominio nuovo si aggiornano tutti quelli del sito.
- Il browser invia solo l'identificativo di un file già trovato dalla scansione, mai un percorso.

**Fatta quando:** da una serie in corso un clic apre l'episodio giusto dal NAS.

### Titoli (realizzati il 20/12/2026)
- Titolo principale in italiano, altrimenti in inglese; il romaji sta sotto, piccolo e in corsivo.
- Fonti, senza chiavi: titolo della pagina italiana di Wikipedia, poi i sinonimi di AniList riconosciuti come italiani. Se il titolo italiano è solo il romaji si usa quello inglese. Le stagioni successive prendono il numero.
- Da AniList e Wikipedia partono solo ID e titoli degli anime. I titoli non trovati si ricercano dopo un mese.
- Nella scheda, "Correggi titolo, sinossi o episodi" ha la precedenza su tutto. La ricerca nella lista funziona con qualsiasi titolo.

### Fase 3: schede in italiano (realizzata il 20/12/2026)
- **Testi:** sinossi, titoli e trame degli episodi da TMDB in italiano; dove manca la traduzione resta l'inglese, segnalato. Serve la chiave gratuita, da incollare in Impostazioni: resta nel database locale e il server non la rimanda mai al browser.
- **Abbinamento:** gli ID vengono da Fribb/anime-lists. Se TMDB unisce, divide o rinumera le stagioni, si usa la data di uscita; un prologo tra gli speciali diventa l'episodio 1; si può correggere nella scheda con il link TMDB e il numero del primo episodio.
- **Stagioni:** la scheda elenca tutta la serie in ordine di uscita. Il pannello Stagioni mostra stagioni e film che mancano dalla lista (serie TV, ONA e film), con Aggiungi e Ignora. Le serie droppate sono escluse. Funziona senza chiave.
- **Aggiornamento:** ogni giorno per le serie non concluse, ogni 30 giorni per i testi incompleti.

**Fatta quando:** le serie in corso mostrano episodi e stagioni corretti. Verificato sui dati reali: tutte le serie in corso hanno il numero giusto di episodi.

### Rinomina dei file (realizzata il 20/12/2026)
- Dalla scheda, **Rinomina i file**: anteprima modificabile riga per riga, poi conferma. Schema: `Serie - 1x01 - Titolo.mp4`, a scelta con `[SUB ITA] [FHD]` in coda, oppure `Serie - 01 - Titolo` se il file non indica la stagione.
- Sono già selezionati solo i file senza titolo, quando il titolo italiano esiste. Chi ha già un titolo resta com'è, salvo scelta esplicita.
- Cambia solo il nome, mai la cartella, e mai sopra un file esistente. Sottotitoli e file di accompagnamento con lo stesso nome cambiano insieme al video. Il collegamento all'anime resta.
- Registro nella tabella `rinomina`: si annulla dall'ultima rinomina all'indietro. Film e file senza numero di episodio sono esclusi.
- Rinumerazione (23/12/2026): un file collegato da solo a un episodio diverso da quello nel nome riceve la proposta con il numero giusto e il titolo che ha già, mai selezionata da sola. Vale anche per i nomi senza numero.
- Riepiloghi (23/12/2026): `13R` nel nome = riepilogo o speciale dopo l'episodio 13. Si apre dalla scheda, ma resta fuori da avanzamento, conteggi, mancanti e spostamento (colonna `file.riepilogo`, vista `collegamento_tutti`).

### Stagioni con numerazione unica (20/12/2026)
- Un gruppo di file numerato di seguito (Fairy Tail 1-277) si divide tra le stagioni seguendo i seguiti di AniList, anche se una stagione non è nella lista.
- Le stagioni aggiunte dopo la conferma prendono da sole gli episodi rimasti fuori; quelle assenti si possono aggiungere da "I tuoi file". Si completa solo se la serie copre tutti i file, e gli abbinamenti già confermati non si spostano.

### Sottocartelle ed episodi mancanti (20/12/2026)
- "Dove guardarlo" ha un pulsante per ogni sottocartella che contiene episodi di quell'anime.
- Gli episodi mancanti sono quelli assenti da tutti i luoghi, dal primo all'ultimo presente: quelli dopo l'ultimo file contano solo se la serie è finita (`stato_uscita = FINISHED`).
- Avviso (23/12/2026): per le serie finite un "!" rosso accanto a NAS o Locale, dove sta il grosso dei file (`mancano` in `/api/lista`), e il filtro "Con episodi mancanti".
- File con più episodi (23/12/2026): `65-66`, `87-88-89`, `099+100`, solo numeri consecutivi e attaccati. Colonna `file.fino`; `collegamento` resta a una riga per file, è `righeAbbinate` a ripeterlo per ogni episodio. Visto fino in fondo, li segna tutti.

### Film e OAV dentro le cartelle delle stagioni (20/12/2026)
- Un singolo file si può collegare a un anime dalla scheda o da "I tuoi file": vale più del collegamento del suo gruppo e lo si può togliere.
- "Da confermare" propone i film e gli OAV riconosciuti dal sottotitolo nel nome del file. Niente si collega senza conferma.

### Titoli italiani degli episodi (realizzati il 20/12/2026)
- Dove TMDB non ha il titolo italiano, si copia la tabella degli episodi dal browser (di solito da AnimeClick) e si incolla nella scheda o nella finestra di rinomina. Vale anche un elenco semplice, `1. Titolo`.
- Niente download automatico: AnimeClick blocca le letture automatiche con una verifica anti-bot, che l'app non aggira.
- AnimeClick conta di seguito tutte le stagioni: lo scarto si calcola dagli episodi delle stagioni precedenti e si può indicare a mano. I segnaposto come "Episodio 396" si scartano e resta il titolo di TMDB.

### Passaggio sul NAS (completato il 20/12/2026)
Provato su un QNAP ARM a 64 bit con 2 GB di memoria. Prova di Node 26 riuscita il 20/12/2026 (pagine di memoria da 64 KB).
1. **App nel contenitore:** `npm run nas` compila e copia il programma in `Container\anime-list-manager\app`; la prima volta copia anche la lista. `npm run nas -- --dati` la sostituisce, a contenitore fermo. Configurazione in `nas/compose.yml`.
2. **Password:** obbligatoria quando l'app risponde alla rete, assente sul PC. Si crea con il codice scritto nei log; 5 errori bloccano per 15 minuti. Sta in `dati/accesso.json`, fuori dalle copie del database. Se si dimentica: avviare una volta con `ALM_AZZERA_PASSWORD=si`, poi togliere la variabile.
3. **Aiutante sul PC:** `npm run aiutante` lo collega con un codice creato in Impostazioni, poi gira nascosto e può partire con Windows. È sempre il PC a chiamare il NAS, quindi sul PC non si apre nessuna porta. Apre VLC e le cartelle, comunica l'elenco di `D:\Video`, cambia i nomi dei file locali; rifiuta ogni percorso fuori dalle due cartelle dei video. `npm run aiutante -- rimuovi` lo toglie da Windows. Gli avvisi arriveranno con la fase 4.
   Dopo il passaggio fa fede la lista sul NAS: non usare più `npm run nas -- --dati`, che la sostituirebbe.
4. **Accesso da fuori (attivo dal 20/12/2026):** `https://esempio.ddns.net:4777`. Un secondo contenitore (Caddy, `nas/Caddyfile`) cifra e rinnova da solo il certificato. Sul router: esterna 4777 verso 8443 del NAS, esterna 80 verso 8081 (serve a Let's Encrypt). Mai 4777 verso 4777: l'app la rifiuta, perché non è cifrata. La porta di amministrazione del NAS resta chiusa.

### Fase 4: alert (completata il 22/12/2026)
- Ogni 15 minuti si leggono i feed ufficiali di AnimeWorld (15 voci) e AnimeSaturn (60 voci). L'ID AniList si legge una sola volta dalla pagina di ogni serie, quindi l'abbinamento è esatto.
- AnimeWorld è il sito principale, gli altri due sono di riserva. Il suo feed ha solo 15 voci: all'avvio, e quando non si riaggancia alle voci già lette, si recuperano gli ultimi 120 episodi dalla pagina `/updated`.
- AnimeUnity (`animeunity.cv`, senza `www`) non ha RSS: si leggono gli ultimi 20 episodi dall'elenco JSON della sua pagina iniziale. Non riporta la data di uscita: vale la prima lettura, corretta dagli altri siti quando hanno lo stesso episodio.
- Novità: serie in corso, episodio successivo a quello visto, nella lingua impostata (ITA = solo doppiato; altrimenti solo sub), per 7 giorni.
- Etichetta gialla e bordo sull'anime, riquadro nella scheda, pagina Novità, ordinamenti per novità e per episodi da vedere.
- Notifica di Windows tramite l'aiutante: una sola per episodio; se il PC è spento arriva alla riaccensione.

### Fase 5: rifiniture (completata il 23/12/2026)

**5.1 Avanzamento automatico** (completato il 22/12/2026)
- VLC sul PC: l'aiutante lo apre con il suo controllo locale (solo 127.0.0.1, password casuale a ogni apertura) e ne manda la posizione all'app. Al 90% l'episodio si segna visto, con Annulla; se interrotto, anche dopo pochi secondi, si riprende da lì.
- Conta solo il prossimo episodio: riguardarne uno vecchio o saltare avanti non cambia l'avanzamento.
- Siti: aprendo il prossimo episodio da un link, dopo almeno 5 minuti e al ritorno nell'app compare "Hai visto l'episodio N?".
- Scartati: estensione per Chrome (scelta dell'utente); pagina di AnimeWorld dentro l'app (il sito lo vieta con `X-Frame-Options: SAMEORIGIN`, e la posizione del video non sarebbe comunque leggibile).

**5.2 Telefono**
- a) Fatta il 22/12/2026. `web/public/app.webmanifest`; si installa solo dall'indirizzo https. Sul telefono comandi in una riga e filtri chiusi.
- b) Fatta il 22/12/2026. `web/Lettore.tsx`, `server/video.ts`. Su telefoni e tablet il video si apre nell'app: posizione ogni 10 s, ripresa, visto al 90% dopo almeno 8 s guardati, Annulla, episodio dopo.
  - Il video passa da un indirizzo casuale valido 12 ore e per un solo file (`/api/video/…`), senza password: serve anche a VLC. I collegamenti si perdono al riavvio e l'app ne chiede uno nuovo.
  - Corretto il 23/12/2026: l'indirizzo conteneva il nome del file e oltre i 100 caratteri il server lo rifiutava (circa 1.200 episodi). Ora finisce sempre con `video.<estensione>`.
  - Formati provati con Chrome 159 su Windows: H.264, HEVC 8 e 10 bit, AV1, anche in MKV, con audio AAC. Non vanno AVI e audio AC3. Sul telefono dell'utente (23/12/2026) vanno MKV con H.264 e MKV con HEVC a 10 bit.
  - File convertiti (23/12/2026): se cambia solo l'estensione, l'episodio si apre lo stesso e conserva id e collegamento, anche singolo. Con due candidati non si sceglie.
  - VideoOptimizer 1.3.0: per gli anime AC3, E-AC3 e DTS diventano AAC stereo; film e serie TV restano com'erano.
  - "Apri in VLC" con titolo e punto di ripresa. VLC per Android non comunica la posizione a una pagina: al ritorno c'è la domanda "Hai visto l'episodio N?".
  - AVI, WMV, OGM e TS vanno subito in VLC; audio o immagini non leggibili (AC3, HEVC) vengono segnalati.
  - Nessuna conversione al volo: il processore del NAS non ha l'accelerazione video. I file che stanno solo sul PC restano esclusi.
- d) Fatta il 23/12/2026: lettore anche sui computer (`web/schermo.ts`, `web/ChiediSchermo.tsx`). Ogni browser sceglie una volta tra "Qui, nel browser" e "In VLC sul PC di casa", perché l'aiutante è uno solo e dal portatile farebbe partire VLC a casa. La scelta sta in `localStorage`, si cambia dalle Impostazioni.
  - Per i file che il browser non legge si scarica una lista `.m3u8` con l'indirizzo temporaneo e il punto di ripresa: la apre il VLC di quel computer.
- c) Notifiche dei nuovi episodi sul telefono: scartate.

**5.2 bis Spostamento sul NAS degli episodi visti** (completata il 22/12/2026)
- Dalla scheda, "Sposta sul NAS…": la cartella viene proposta e si conferma una volta per serie; poi gli episodi visti in VLC si spostano da soli dopo 5 minuti, oppure si spostano a mano tutti quelli già visti.
- Casella "Sposta anche gli episodi non ancora visti" (23/12/2026): vale per quella richiesta, non per lo spostamento automatico; gli episodi restano da vedere.
- Ordine dei passaggi: file non in uso, copia con nome provvisorio (`.alm-….parziale`), confronto dell'impronta SHA-256, nome definitivo, Cestino di Windows. Mai sopra un file esistente. Annulla riporta il file sul PC e toglie la copia dal NAS.
- Con più visioni in corso si aspetta la più indietro. I titoli ancora in inglese non si scrivono nel nome.
- Codice: `server/archiviazione.ts` (regole e coda), `server/trasferimento.ts` (file), `web/Archivia.tsx`.
- Scartato: scaricare gli episodi dai siti.

**5.3 Statistiche annuali.** Fatta il 23/12/2026: `server/statistiche.ts`, `web/Statistiche.tsx`, tabella `visto` (diario), colonne `visione.visto_anno` e `anime.durata`.
- Dati di partenza: nell'esportazione di AnimeWorld le date sono tutte 0000-00-00. Dal 20/12/2026 valgono quelle dell'app.
- Diario: una riga per ogni avanzamento fino a 12 episodi; oltre è una serie già vista che si registra, e resta senza anno. Tornando indietro o annullando le righe si tolgono.
- Anno di una serie: quello indicato a mano (scheda o pagina Statistiche), altrimenti la data di fine. Gli episodi senza data contano nell'anno in cui la serie è finita.

**5.4 Sincronizzazione con AniList.** Costruita il 23/12/2026, provata con il profilo vero il 23/12/2026: `server/sincro.ts`, `web/AniList.tsx`, tabelle `sincro` e `sincro_registro`.
- Nei due versi (scelta dell'utente). Al primo invio vale la lista dell'app, dopo un'anteprima; le voci presenti solo su AniList si scelgono una per una.
- Per ogni voce si salva l'ultimo stato concordato, visto dai due lati: così si sa chi è cambiato. Se sono cambiati entrambi vince l'app, e resta scritto nel registro.
- Passano stato, episodi, numero di rewatch e, se scelto, i voti (1-10 = 10-100). Non passano amici, note, date, file e link.
- Le eliminazioni non passano da sole: si decide nella finestra AniList. Oltre 20 cambiamenti in arrivo insieme serve una conferma.
- Tempi: modifiche dell'app entro un minuto, lettura di AniList ogni 15 minuti. Limite attuale di 30 richieste al minuto: il primo invio dura circa mezz'ora e riprende se interrotto.
- Client ID 61241 (pubblico). Il gettone dura un anno, non si rinnova da solo e sta in `dati/anilist.json`, fuori dalle copie del database.

### Altri video (costruita il 23/12/2026)

- Sezione a parte per film, telefilm, cartoni, spettacoli, documentari e amatoriali (`anime.tipo`). La lista degli anime resta com'era. Mai su AniList; statistiche separate; Novità e stagioni mancanti valgono solo per gli anime.
- Una scheda per serie, con le stagioni nella tabella `stagione_video`. Gli episodi hanno un conteggio unico (2x01 = 25): tutto ciò che valeva per gli anime continua a valere. Se cambia il numero di episodi di una stagione, l'avanzamento resta sullo stesso episodio.
- Cartelle aggiuntive (`ALM_ALTRI`) in sola lettura, sia nel codice (`server/disco.ts`) sia nei volumi del contenitore. I percorsi iniziano con `@Nome/`. Rinomina e spostamento valgono solo per i file nella cartella principale e sul PC.
- Abbinamenti proposti da TMDB e sempre confermati: "sicuro" solo se il titolo coincide e non ci sono omonimi altrettanto noti. L'animazione giapponese va tra gli anime.
- Video personali (cartella `Amatoriali` e `ALM_PRIVATE`): mai cercati su internet.
- Doppioni: una scheda con più versioni, nessun file cancellato. Gli ISO contano come presenti ma non si aprono.
- Codice: `server/nomiVideo.ts` (nomi), `server/altri.ts` (abbinamento e schede), `server/stagioniVideo.ts` (numerazione), `web/Altri.tsx`.

## 8. Rischi

| Rischio | Contromisura |
|---|---|
| PC spento: l'RSS di AnimeWorld tiene solo 15 episodi e qualcuno può sfuggire | All'avvio, confronto con il calendario AniList e controllo delle pagine delle sole serie in corso |
| I siti cambiano dominio o struttura | Domini configurabili, un modulo separato per sito, errore visibile nell'app |
| Nomi dei file irregolari sul NAS | Abbinamento proposto e confermato, mai automatico |
| Numerazione assoluta o per stagione (per esempio ep. 51 = S2E26) | Scostamento impostabile per ogni fonte |
| Perdita dei dati | Copia automatica giornaliera del database, anche sul NAS |

## 9. Decisioni prese

1. Stati uguali a quelli di AnimeWorld; la posizione dei file è un'informazione separata.
2. L'app gira su questo PC. Il QNAP è un'evoluzione possibile.
3. La lista di partenza è l'XML di AnimeWorld. Dopo la prima importazione fa fede l'app: un nuovo export non sovrascrive nulla senza una scelta esplicita.
4. Gli amici sono solo nomi.
5. I rewatch hanno un avanzamento proprio.
6. Allineamento con AnimeWorld (solo XML, confermato il 20/12/2026): dal pulsante **Confronta** si carica l'export XML, si vedono le differenze e si sceglie campo per campo che cosa copiare nell'app. L'app non scrive su AnimeWorld. I rewatch non vengono confrontati.

## 10. Uso

- **Avvio:** l'app è sempre attiva sul NAS, su l'indirizzo scritto in `.env`; `Avvia.cmd` la apre nel browser. Senza NAS si usa `npm start`.
- **Dati:** `dati/anime.db`; copie giornaliere in `dati/backup` (ultime 14).
- **Dopo una modifica all'interfaccia:** `npm run build`. Verifiche: `npm test` e `npm run check`.
- **Configurazione** (variabili d'ambiente, utili per il QNAP): `ALM_PORTA`, `ALM_HOST`, `ALM_HOST_AMMESSI`, `ALM_DATI`, `ALM_LOCALE` e `ALM_ARCHIVIO` (cartelle dei video), `ALM_ALTRI` (altre cartelle, in sola lettura), `ALM_PRIVATE` (video personali), `ALM_VLC`. Cartelle viste dal PC, indirizzo del NAS e dominio stanno in `.env` (modello: `.env.example`).
- **Impostazioni:** icona con i cursori in alto, per la chiave TMDB.
- **File:** pulsante File in alto. Controlla le proposte, poi Conferma; ciò che non è anime si mette in Ignora.

## 11. Criteri dell'interfaccia

- Testo di almeno 14 px, contrasto minimo 4,5:1, pulsanti da 44 px sul touch.
- Azioni rapide annullabili (**Annulla** dopo un +1); conferma solo per le eliminazioni.
- Filtri e pannello aperto stanno nell'indirizzo: ricaricare o premere Indietro non fa perdere il punto.
- Tre viste: lista, griglia, griglia compatta (dati su fondo pieno sopra la copertina, +1 sempre visibile, dettagli nel suggerimento).
- Icone in `web/Icone.tsx`, colori come variabili in cima a `web/stile.css`.
- Due temi dalla palette del logo, invertiti tra loro: chiaro = testo verde notte su crema, scuro = testo crema su verde notte. Intestazione verde notte in entrambi.
- Giallo luna per l'azione principale su fondo scuro, verde su fondo chiaro. Il pulsante in alto alterna automatico (segue Windows), chiaro e scuro.

## 12. Logo

Tre proposte statiche in `logo/proposte/` (`tavola.png` le mostra insieme): Sguardo, Kitsune, Sigla. Scelta la direzione Kitsune, ridisegnata con il personaggio zibellino dell'utente: `logo/zibellino/`, approvata (sfondo Notte di luna) e usata nell'app (`web/public/`). Il personaggio è ispirato a un disegno di chemicalkirin.

Versione animata: `logo/logo-animato.mp4` (5,2 s, 1080p, 60 fps). Sorgente Remotion in `logo/animazione/`: tempi in `src/tempi.json`, suoni sintetizzati. Da quella cartella: `bash suono.sh`, poi `npx remotion render src/index.ts Logo ../logo-animato.mp4 --crf 16`.
