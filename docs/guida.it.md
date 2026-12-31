# Guida d'uso

**Italiano** · [English](guide.en.md) · [Torna al README](../README.md)

1. [Installazione sul PC](#1-installazione-sul-pc)
2. [Primi passi](#2-primi-passi)
3. [La lista](#3-la-lista)
4. [La scheda di un anime](#4-la-scheda-di-un-anime)
5. [I tuoi file](#5-i-tuoi-file)
6. [Guardare un episodio](#6-guardare-un-episodio)
7. [Rinominare e spostare i file](#7-rinominare-e-spostare-i-file)
8. [Novità e stagioni mancanti](#8-novità-e-stagioni-mancanti)
9. [Statistiche](#9-statistiche)
10. [Sincronizzazione con AniList](#10-sincronizzazione-con-anilist)
11. [Installazione sul NAS](#11-installazione-sul-nas)
12. [Telefono](#12-telefono)
13. [Copie di sicurezza e problemi comuni](#13-copie-di-sicurezza-e-problemi-comuni)
14. [Film, telefilm e altri video](#14-film-telefilm-e-altri-video)
15. [Accesso per gli amici](#15-accesso-per-gli-amici)
16. [Che cosa vede un ospite](#16-che-cosa-vede-un-ospite)

Gli screenshot mostrano una lista dimostrativa: voti, amici e avanzamento sono inventati.

## 1. Installazione sul PC

1. Installa [Node.js](https://nodejs.org) 26 o successivo e, per guardare i video, [VLC](https://www.videolan.org).
2. Scarica il progetto e, dalla sua cartella, esegui:

   ```powershell
   npm ci
   npm run build
   ```

3. Copia `.env.example`, chiama la copia `.env` e scrivi dove tieni i video. Se non hai file, salta questo passaggio.

   | Riga | Che cosa indica | Etichetta nell'app |
   |---|---|---|
   | `ALM_PC_LOCALE` | la cartella sul PC, per esempio `D:\Video` | Locale |
   | `ALM_PC_ARCHIVIO` | la cartella dell'archivio, per esempio `\\NAS\Anime` | NAS |

4. Avvia con `npm start` e apri <http://localhost:4777>. In alternativa fai doppio clic su `Avvia.cmd`. L'app resta attiva finché la finestra è aperta.

Se hai un NAS che può eseguire contenitori, puoi passare direttamente alla [sezione 11](#11-installazione-sul-nas).

## 2. Primi passi

**Riempi la lista.** Hai due modi:

- **Aggiungi anime**: scrivi il titolo giapponese o inglese, scegli lo stato e premi Aggiungi.
- **Impostazioni → Confronta con AnimeWorld**: carica un file XML in formato MyAnimeList, per esempio quello esportato da AnimeWorld. Vedi le differenze e scegli che cosa copiare; niente viene sostituito da solo.

![Ricerca e aggiunta di un anime](screenshots/aggiungi.webp)

**Attiva i testi in italiano.** Apri le impostazioni (icona con i cursori), crea la chiave gratuita di TMDB seguendo i passaggi e incollala. Trame e titoli degli episodi si scaricano da soli.

![Impostazioni](screenshots/impostazioni.webp)

**Aggiungi gli amici** con il pulsante Amici: bastano i nomi. Poi, nella scheda di ogni anime, indichi con chi lo guardi. Se vuoi, un amico può avere un [accesso suo](#15-accesso-per-gli-amici).

## 3. La lista

![Lista degli anime in corso](screenshots/lista.webp)

- In alto scegli lo **stato**: In corso, Completati, In pausa, Droppati, Da guardare.
- **+1** segna visto il prossimo episodio. Hai qualche secondo per premere **Annulla**.
- **▶** apre il prossimo episodio nel browser, dal punto in cui eri rimasto. Se il browser non può aprirlo, l'app ti dice perché e, quando si può, propone VLC.
- I trattini indicano quanti episodi già usciti ti restano da vedere.
- L'etichetta gialla segnala un episodio appena uscito.
- Puoi filtrare per amico, genere e posizione dei file, e ordinare anche per novità o episodi da vedere. I filtri attivi compaiono sopra la lista: premili per toglierli. Il tasto `/` porta alla ricerca.
- Sul telefono i filtri stanno nel pulsante **Filtri**; Amici, File, Stagioni, Statistiche, Impostazioni e Tema stanno nel **Menu**.

I tre pulsanti a destra cambiano la vista: lista, griglia e griglia compatta. L'icona del sole o della luna cambia il tema.

![Vista a griglia con il tema scuro](screenshots/griglia-scura.webp)

![Vista a griglia compatta](screenshots/griglia-compatta.webp)

## 4. La scheda di un anime

Premi su un anime per aprirla.

![Scheda di un anime](screenshots/scheda.webp)

In alto trovi le icone dei siti, che cercano l'anime su ognuno, a che punto sei, il pulsante per guardare e i campi: stato, episodio, voto, lingua e note. Il resto è in parti chiuse, che dicono già l'essenziale: premile per aprirle.

Le lingue possono essere più di una, compresa **Altra lingua sottotitolata**.

- **Episodi**: titoli, trame ed episodi mancanti; premi su un titolo per leggere la trama, su ▶ per guardarlo.
- **Trama**, **Stagioni e opere collegate**.
- **Con chi e rewatch**: gli amici, le date e le altre visioni.
- **File**: cartelle, rinomina, spostamenti. La riga è rossa se manca qualcosa.
- **Altro**: visibilità agli ospiti, correzioni, elimina.

In **Con chi e rewatch** e in **Altro**:

- **Inizia un rewatch**: un nuovo avanzamento, che non tocca quello già completato.
- **Segui anche con altri**: un secondo avanzamento della stessa serie, per esempio con un amico.
- **Correggi titolo, sinossi o episodi**: ciò che scrivi a mano ha la precedenza sugli aggiornamenti automatici.

![Episodi e visione personale](screenshots/scheda-episodi.webp)

## 5. I tuoi file

L'app legge le cartelle all'avvio, ogni 6 ore e quando premi **Rileggi le cartelle**. Collegare i file non li modifica.

![Abbinamento dei file agli anime](screenshots/file.webp)

1. Premi **File**.
2. In **Da confermare** controlla le proposte: togli la spunta a quelle sbagliate, oppure premi **Cambia**.
3. Premi **Conferma**. Gli episodi che aggiungi dopo si collegano da soli.
4. In **Senza proposta** trovi ciò che non è stato riconosciuto: scegli l'anime, oppure **Ignora**. Se è un film, un telefilm o un cartone, premi **Non è un anime**: passa nella sezione [Altri video](#14-film-telefilm-e-altri-video).

I nomi riconosciuti sono i più comuni: `Titolo - 04`, `Titolo - 2x06`, `Titolo S02E06`, `Titolo_Ep_11_SUB_ITA`, e le sottocartelle `Stagione 02`.

Nella scheda, **Episodi** mostra i file che hai e, in rosso, quelli che mancano.

Un file può contenere più episodi, come `Serie - 65-66 - Titolo`. Vederlo fino in fondo segna tutti i suoi episodi.

Nella lista, un **!** rosso accanto a **NAS** o **Locale** dice che la serie è finita ma ti mancano degli episodi: passaci sopra per sapere quali. Per vederle tutte insieme: **Dove → Con episodi mancanti**.

![File di una serie](screenshots/scheda-file.webp)

## 6. Guardare un episodio

I video si aprono **nel browser**, su ogni dispositivo. Verso la fine (90%) l'episodio si segna visto; se ti fermi prima, la volta dopo riparti da lì, anche se avevi iniziato in VLC.

**Apri in VLC** è la riserva, per ciò che il browser non può aprire: un formato che non legge, oppure un file che sta solo sul PC. Non serve configurare VLC. Con l'app sul NAS, la prima volta che lo usi ogni computer ti chiede dove aprirlo; la scelta si cambia dalle impostazioni.

- **Sul PC di casa**: serve l'[aiutante](#collegare-il-pc). Apre anche i file che stanno solo sul PC.
- **Su questo computer**: per il portatile, anche fuori casa. Si scarica un piccolo file che apre il video in VLC. Solo file sul NAS.

![Lettore nel browser](screenshots/lettore.webp)

Il pulsante con i cursori apre il menu del lettore:

- **Audio**: la lingua, se il file ne contiene più di una. Il video riparte dallo stesso punto.
- **Sottotitoli**: quelli dentro il file, in tre dimensioni. Il pulsante **CC** li accende e li spegne. Se ascolti in italiano e il file ha i soli cartelli, compaiono da soli.
- **Velocità**: 1×, 1,25×, 1,5× o 2×.

Audio, sottotitoli, velocità e volume restano memorizzati per ogni serie; sul telefono il volume si regola con i suoi tasti. Con la tastiera: spazio (pausa), frecce (10 secondi avanti o indietro), F (schermo intero), C (sottotitoli), M (togli l'audio), N (episodio successivo).

**Episodio successivo.** Il pulsante sta sempre nella barra, a destra; a fine episodio lo ritrovi in mezzo al video.

- Se è spento, premilo per leggere il motivo: ultimo episodio, non ancora uscito, non ancora sul NAS, solo sul PC di casa, formato che il browser non apre.
- L'episodio si segna visto prima di passare al successivo. Se lo salti senza guardare la parte finale non si segna, e il lettore te lo dice.
- **A fine episodio → Passa da solo al successivo**, nel menu del lettore, lo fa partire dopo 8 secondi. All'inizio è spento e vale per il browser in cui lo scegli.

> **Sul computer serve l'accelerazione grafica attiva.** In Chrome o Edge: **Impostazioni → Sistema**, poi riavvia il browser. Senza, i video HEVC si sentono ma lo schermo resta nero. Vale anche per gli ospiti.

Il browser legge MP4 e MKV con video H.264, HEVC o AV1 e audio AAC, se il dispositivo li supporta. Per gli altri formati (AVI, audio AC3) e per i sottotitoli fatti di immagini serve VLC.

**Convertire i file.** [VideoOptimizer](https://github.com/montagutiluca/VideoOptimizer) prepara i video per la TV e per il browser. Se nel suo `config.json` indichi in `cartella_app` la cartella `dati` dell'app, le consegna anche l'elenco dei file da sistemare e delle lingue: nella lista compaiono **Non nel browser** o **Muto nel browser**, e la scheda ti avvisa se le lingue indicate non corrispondono ai file.

**Da un sito**: se apri un episodio nuovo dal suo link, quando torni l'app ti chiede se lo hai visto.

## 7. Rinominare e spostare i file

**Rinomina i file**, nella scheda, aggiunge numero e titolo italiano dell'episodio. Vedi l'anteprima, puoi correggere ogni nome, e puoi annullare l'ultima rinomina. Se hai collegato un singolo file a un episodio diverso da quello scritto nel nome, propone anche il numero corretto. Un file esistente non viene mai sostituito.

Un riepilogo o uno speciale senza numero proprio prende una **R** dopo il numero dell'episodio che lo precede: `Serie - 1x13R - Il riassunto`. Si guarda dalla scheda, al suo posto tra gli episodi, e si segna visto come loro; il numero di episodi della serie non cambia.

![Anteprima della rinomina](screenshots/rinomina.webp)

**Sposta sul NAS…** porta nell'archivio gli episodi visti che stanno sul PC. Confermi la cartella una volta per serie; da lì in poi, se vuoi, gli episodi visti in VLC si spostano da soli dopo 5 minuti. L'app copia il file, controlla che la copia sia identica e solo allora mette l'originale nel Cestino. Con **Sposta anche gli episodi non ancora visti** ci vanno subito tutti, così li guardi anche da fuori casa: restano da vedere.

Per seguire tutti gli spostamenti insieme apri **File**: in cima, **Spostamenti sul NAS** mostra per ogni serie quanti episodi sono arrivati, quello in copia, quelli in attesa e quelli fermi, da riprovare. Quelli finiti restano visibili 12 ore e si possono ancora annullare.

![Spostamento degli episodi visti](screenshots/sposta-sul-nas.webp)

### Riordinare le cartelle del NAS

**File → Riordina le cartelle…** mette tutte le serie nello stesso ordine:

| Serie | Dove vanno i file |
|---|---|
| Più stagioni | `Serie/Stagione 02/Serie - 2x01 - Titolo` |
| Una stagione sola | `Serie/Serie - 01 - Titolo` |
| Film, OAV e speciali | `Serie/Film e OAV` |

Le parti di una stessa stagione restano insieme e la numerazione prosegue. Si fa una serie alla volta: vedi ogni nome prima e dopo, puoi cambiare il nome della serie, la stagione di ogni voce o lasciare tutto dov'è, e finché non confermi non si sposta niente. Sottotitoli e file di accompagnamento seguono il loro video; collegamenti ed episodi visti restano gli stessi. **Annulla** rimette i file dov'erano.

In **Da decidere** ci sono le serie che l'app non sa ordinare da sola: saghe, cartelle con un nome proprio, serie diverse nella stessa cartella. Controlla la proposta prima di confermare.

Quando arriva la seconda stagione di una serie che ne aveva una sola, **Sposta sul NAS…** propone di mettere in ordine anche la prima: finisce in `Stagione 01`, con i nomi `1x01`. Puoi togliere la spunta.

## 8. Novità e stagioni mancanti

**Novità** elenca gli episodi usciti negli ultimi 7 giorni per le serie in corso. Conta la lingua che hai scelto nella scheda: con ITA vedi solo i doppiati. Se colleghi il PC, arriva anche una notifica di Windows.

![Nuovi episodi](screenshots/novita.webp)

**Stagioni** mostra seguiti e film delle tue serie che non hai ancora in lista. **Ignora** nasconde quelli che non ti interessano.

![Stagioni mancanti](screenshots/stagioni.webp)

## 9. Statistiche

Anime finiti, episodi, ore, voti e generi, in totale o per anno. Le serie viste prima di usare l'app non hanno una data: puoi indicare l'anno da questa pagina o dalla scheda.

![Statistiche](screenshots/statistiche.webp)

## 10. Sincronizzazione con AniList

Tiene uguali le due liste: un episodio segnato da una parte arriva anche dall'altra.

1. Apri **Impostazioni → Apri AniList**, segui il link e autorizza l'app.
2. Copia il codice che compare e incollalo nell'app. **Non darlo a nessuno**: permette di modificare il tuo profilo.

   ![Collegamento del profilo](screenshots/anilist-collega.webp)

3. Premi **Mostra che cosa cambia**. Finché non avvii, su AniList non viene scritto nulla.
4. Scegli se inviare i voti e se rendere private le voci nuove, poi premi **Avvia la sincronizzazione**.

   ![Anteprima del primo invio](screenshots/anilist-anteprima.webp)

Da sapere:

- Al primo invio, dove i dati sono diversi vale la lista dell'app.
- AniList accetta poche richieste al minuto: con centinaia di anime il primo invio può durare mezz'ora.
- Poi le modifiche dell'app partono entro un minuto; quelle di AniList arrivano entro 15 minuti, o subito con **Sincronizza ora**.
- Se cambi lo stesso anime da entrambe le parti, vale l'app.
- Le eliminazioni non passano da sole: l'app ti chiede che cosa fare.
- Amici, note, date, file e link non vengono inviati.
- Il codice dura un anno, poi va rinnovato.

Il collegamento usa l'applicazione AniList registrata per questo progetto. Per usarne una tua, creala nelle [impostazioni di AniList](https://anilist.co/settings/developer) con indirizzo di ritorno `https://anilist.co/api/v2/oauth/pin` e cambia `CLIENT` in `server/sincro.ts`.

## 11. Installazione sul NAS

Così l'app è sempre accesa e raggiungibile da ogni dispositivo. I passaggi sono per QNAP con Container Station; altrove cambiano i percorsi in `nas/compose.yml`.

1. Nel file `.env` del PC scrivi `ALM_INDIRIZZO` (indirizzo dell'app, per esempio `http://192.168.1.10:4777`), `ALM_CONDIVISA` (cartella condivisa dei contenitori) e, se vuoi l'accesso da fuori, `ALM_DOMINIO`.
2. Dal PC esegui `npm run nas`: controlla l'app (serve Edge o Chrome), la compila e la copia sul NAS. Se un controllo fallisce non copia nulla. La prima volta copia anche la lista, se ne hai una.
3. Copia `nas/compose.yml` in `nas/compose.mio.yml` (git lo ignora), sostituisci indirizzo, dominio e cartella dei video, poi incollalo in **Container Station → Applicazioni → Crea**. Se non ti serve l'accesso da fuori, togli il servizio `https`.
4. Apri l'indirizzo dell'app. Per creare la password serve il codice scritto nei log del contenitore `anime-list-manager`.

Per aggiornare: `npm run nas`, poi riavvia il contenitore. Se cambia la configurazione (`compose`), riavviare non basta: va incollata di nuovo in **Container Station → Applicazioni → anime-list-manager → Ricrea**.

> Dopo il passaggio la lista che conta è quella sul NAS. `npm run nas -- --dati` la sostituisce con quella del PC: usalo solo per un ripristino.

### Collegare il PC

L'**aiutante** permette all'app sul NAS di aprire VLC, mostrare le notifiche e vedere i file che stanno solo sul PC.

1. Nell'app: **Impostazioni → Collegamento con il PC → Crea un codice**.
2. Sul PC, nella cartella del progetto: `npm run aiutante`, poi inserisci il codice.

Può partire insieme a Windows. È il PC a chiamare il NAS, quindi sul PC non si apre nessuna porta. Per toglierlo: `npm run aiutante -- rimuovi`.

### Accesso da fuori casa

Serve un dominio, anche gratuito (DDNS), che punti alla tua connessione. Il secondo contenitore ottiene da solo il certificato https. Sul router inoltra:

| Porta esterna | Verso il NAS |
|---|---|
| 4777 | 8443 |
| 80 | 8081 (serve per il certificato) |

Non inoltrare la porta 4777 verso la 4777: quella non è cifrata. Non esporre mai la pagina di amministrazione del NAS.

## 12. Telefono

Apri l'indirizzo https dell'app e, dal menu del browser, scegli **Aggiungi a schermata Home**. I video si aprono nell'app; per i formati che il telefono non legge c'è **Apri in VLC**.

<p>
<img src="screenshots/telefono-lista.webp" alt="Lista sul telefono" width="250">
<img src="screenshots/telefono-scheda.webp" alt="Scheda sul telefono" width="250">
<img src="screenshots/telefono-griglia.webp" alt="Griglia compatta sul telefono" width="250">
</p>

## 13. Copie di sicurezza e problemi comuni

Ogni giorno l'app copia la lista in `dati/backup` e tiene le ultime 14 copie. Per ripristinarne una: ferma l'app, metti la copia al posto di `dati/anime.db`, elimina `anime.db-wal` e `anime.db-shm` se ci sono, riavvia.

| Problema | Che cosa fare |
|---|---|
| Errore 502 subito dopo un riavvio del NAS | L'app sta ancora partendo: riprova dopo un minuto |
| "Il PC di casa è spento, oppure l'aiutante è chiuso" | Accendi il PC, oppure esegui `npm run aiutante` |
| Il video si sente ma non si vede | È in HEVC e quel computer non lo legge. In Chrome o Edge: **Impostazioni → Sistema**, attiva l'accelerazione grafica e riavvia il browser. Edge può chiedere anche "Estensioni video HEVC" dal Microsoft Store. Una scheda video molto vecchia non basta |
| Il video si vede ma non si sente | L'audio è in un formato che il browser non legge: usa VLC, oppure converti il file |
| Una lingua o un sottotitolo è in grigio nel lettore | Il browser non sa leggere quella traccia: usa VLC, oppure converti il file |
| Un ospite ha dimenticato la password | **Amici → Nuovo invito**: la sua lista resta |
| "Troppi tentativi" | Aspetta il tempo indicato. Da casa puoi entrare anche se qualcuno sta provando da fuori |
| VLC non trovato | Scrivi il percorso in `.env` con `ALM_VLC` |
| Password dimenticata | Avvia una volta il contenitore con `ALM_AZZERA_PASSWORD: "si"`, poi togli la riga |
| Una serie ha gli episodi sbagliati | Nella scheda, **Correggi titolo, sinossi o episodi**: indica la pagina TMDB e il primo episodio |
| Manca il titolo italiano degli episodi | **Rinomina i file → Titoli degli episodi in italiano**: incolla un elenco, `1. Titolo` per riga |

## 14. Film, telefilm e altri video

Accanto agli anime c'è la sezione **Altri video**: film, telefilm, cartoni, spettacoli, documentari e video amatoriali. Stato, voto, note, amici e lettore funzionano come per gli anime. Questi titoli non vanno mai su AniList e hanno statistiche separate.

![La sezione Altri video](screenshots/altri-lista.webp)

**Cartelle.** L'app può leggere altre cartelle, oltre a quella degli anime. Di norma non le modifica mai. Si indicano con `ALM_ALTRI`: nel file `nas/compose.yml`, insieme ai volumi, se l'app è sul NAS; in `.env` se è sul PC. Se usi l'aiutante, riavvialo dopo l'aggiornamento.

**Aggiungere ciò che hai già.**

1. In **Altri video** premi **Abbina i file**, poi **Cerca i dati**. Titolo italiano, copertina e trama arrivano da TMDB: serve la chiave, nelle Impostazioni.
2. In **Pronti** scorri l'elenco, togli la spunta a ciò che non torna e premi **Conferma**.
3. In **Da controllare** spunta le proposte giuste; per le altre premi **Scegli** e cerca il titolo.
4. In **Senza dati** cerca tu, oppure aggiungi con il nome del file.
5. Gli anime trovati in queste cartelle vanno tra gli anime. **Più tardi** e **Ignora** mettono da parte gli altri.

![Conferma degli abbinamenti](screenshots/altri-abbina.webp)

I titoli aggiunti partono da **Da guardare**. Per segnare quelli già visti: **Seleziona**, scegli i titoli, poi **Completati** e **Applica**. Si può annullare.

![Selezione di più titoli](screenshots/altri-selezione.webp)

**Serie.** Una scheda contiene tutte le stagioni, con gli episodi numerati 1x01, 1x02. Il **!** rosso segnala gli episodi mancanti. I nuovi episodi nella stessa cartella si collegano da soli.

![Stagioni ed episodi di una serie](screenshots/altri-scheda.webp)

**Versioni.** Se di un film hai più file, stanno nella stessa scheda: scegli tu quale guardare.

**Rinominare.** Per permetterlo, indica le cartelle in `ALM_ALTRI_SCRIVI`, per esempio `Film,Telefilm`. Se l'app è sul NAS togli anche `:ro` dai loro volumi e ricrea l'applicazione in Container Station: riavviarla non basta. Poi, nella scheda, apri **File** e premi **Rinomina i file**.

- Le serie diventano `Serie - 5x01 - Titolo`, i film `Titolo (anno)`. I nomi già in ordine non cambiano.
- I titoli già scritti nei nomi restano. Se TMDB ne ha uno diverso, puoi scegliere quello.
- **Dividi in cartelle di stagione** sposta i file sciolti in `Stagione 01`, `Stagione 02`… e rinomina le cartelle come `Serie 04` in `Stagione 04`.
- Vedi l'anteprima e puoi annullare l'ultima rinomina. Nessun file viene sostituito. Speciali e video personali non si rinominano da soli.

![Rinomina di una serie, divisa in stagioni](screenshots/altri-rinomina.webp)

**Speciali tra due episodi.** Un film TV o uno speciale può stare al suo posto nella cronologia di una serie. Si segna visto, si riprende e porta al successivo come un episodio, ma non cambia il numero di episodi della serie.

1. Rinomina il file a mano, per esempio da Esplora file: dopo il numero dell'episodio **che lo segue** scrivi `(S1)`. `Serie - 4x15 (S1) - Titolo` si guarda prima del 4x15.
2. Se nello stesso punto ce ne sono altri, usa `(S2)`, `(S3)` nell'ordine in cui vanno visti.
3. Metti il file nella cartella di quella stagione.
4. In **Altri video** apri **Abbina i file** e premi **Rileggi le cartelle**.

Nella scheda lo trovi tra gli episodi, con il suo play. Un prologo si può chiamare anche `1x00`: compare all'inizio della stagione. Gli speciali senza un posto preciso stanno in fondo, nel gruppo **Speciali**, e si guardano uno dopo l'altro come un'ultima stagione: la serie risulta completata dopo l'ultimo. Gli ospiti vedono gli speciali nello stesso punto, come caselle `S1`, `S2`…

**Correggere a mano.** In fondo alla scheda, **Modifica i dati** cambia titolo, tipo, anno, copertina, trama ed episodi per stagione. Per qualcosa che non è tra i file usa **Aggiungi film o serie**.

**Video personali.** I video nella cartella `Amatoriali`, e nelle cartelle indicate con `ALM_PRIVATE`, compaiono con il nome del file e non vengono mai cercati su internet.

**Formati.** Le immagini disco (ISO) risultano presenti, ma non si aprono dall'app. Gli AVI si aprono solo in VLC.

**Sul telefono** la sezione è uguale; il quadratino con la spunta avvia la selezione.

<img src="screenshots/telefono-altri.webp" alt="Altri video sul telefono" width="250">

## 15. Accesso per gli amici

Un amico può entrare nell'app con nome e password, guardare dal browser i video che hai sul NAS e tenere una lista sua. Serve l'app sul NAS, con l'[accesso da fuori casa](#accesso-da-fuori-casa).

**Attivarlo.** Aggiungi `ALM_OSPITI: "si"` alla configurazione del contenitore e ricrea l'applicazione. Senza questa riga nessun ospite può entrare.

**Invitare.**

1. Apri l'app dall'indirizzo https e premi **Amici**.
2. Accanto al nome premi **Attiva accesso**: compare un link.
3. Copialo e mandalo in privato. Vale 7 giorni e una volta sola: chi lo apre sceglie la propria password, che tu non vedi.

![Amici e accessi](screenshots/amici.webp)

- **Blocca** lo fa uscire da tutti i dispositivi; la sua lista resta.
- **Nuovo invito** serve anche a chi ha dimenticato la password.
- **Elimina** cancella l'amico con la sua lista, i voti e le note.

**Che cosa vedono.** Solo i titoli della tua lista che hanno file sul NAS. Mai le tue note, i tuoi voti, i nomi dei file o i video amatoriali. Nella stessa finestra puoi spegnere interi tipi, scegliere quanti ospiti possono guardare insieme e provare con **Vedi come ospite**. Dalla scheda di un titolo puoi nasconderlo.

**Insieme.** Se in un titolo scegli un amico in **Con chi lo guardi**, gli episodi che segni valgono anche per lui. Di quei titoli vedi a che episodio è arrivato e il suo voto; il resto della sua lista e le note non compaiono nell'app.

> I video escono dalla tua connessione: la qualità dipende dalla velocità di invio. Condividi solo ciò che hai il diritto di condividere.

## 16. Che cosa vede un ospite

Dalla pagina d'ingresso si sceglie **Ospite** e si entra con nome e password.

![Pagina d'ingresso](screenshots/accesso.webp)

- **Home**: riprendi da dove eri, titoli da vedere insieme, ultimi arrivi.
- **Ricerca**: scrivendo in Home si apre il Catalogo già filtrato. Catalogo e La mia lista hanno gli stessi filtri (tipo, genere, lingua, ordine); sul telefono sono nel pulsante **Filtri**. Ricaricando la pagina o tornando indietro restano.
- **Catalogo**: tutto ciò che si può guardare. **Da guardare** lo aggiunge alla lista; se c'è già, lo stesso pulsante mostra lo stato e chiede se toglierlo. La scheda si apre dal titolo o dall'immagine.
- **La mia lista**: stati, voti e note personali. Il cestino toglie un titolo, dopo una conferma. Aggiunto di nuovo, torna in **Da guardare** con episodio, voto e note; se era completato riparte dall'inizio. I titoli condivisi restano dov'erano.
- **Insieme**: i titoli condivisi e a che punto siete. Se un episodio segnato insieme non lo hai visto, premi **Non l'ho visto**.
- **Profilo** (l'iniziale in alto): cambia la password o esci.

![Home di un ospite](screenshots/ospite-home.webp)

![Scheda di un titolo per un ospite](screenshots/ospite-scheda.webp)

Il lettore è lo stesso, senza VLC: sul computer serve l'[accelerazione grafica attiva](#6-guardare-un-episodio). Si guarda un video per volta: aprendone uno sul telefono, quello sul computer si ferma. Verso la fine l'episodio si segna visto.

<p>
<img src="screenshots/telefono-ospite.webp" alt="Home di un ospite sul telefono" width="250">
<img src="screenshots/telefono-lettore.webp" alt="Lettore sul telefono, con il menu aperto" width="250">
</p>
