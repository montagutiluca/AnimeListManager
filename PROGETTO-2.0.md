# Anime List Manager 2.0: accesso per gli amici

Studio del 23 dicembre 2026, **approvato il 24 dicembre 2026** con la fase 7 riscritta attorno a VideoOptimizer. Le **fasi da 1 a 5 sono costruite e pubblicate sul NAS** il 24/12/2026, con gli ospiti spenti; la **fase 6 è conclusa**, con gli ospiti accesi e provata da un amico. La **fase 7** è costruita e pubblicata: resta la conversione dei file, a cartelle parziali. La **fase 8** (rilascio 2.0.0) è del 24/12/2026: vedi in fondo.

## 1. Obiettivo

Gli amici entrano con il proprio nome e una password, vedono che cosa c'è sul NAS, lo guardano nel browser e tengono una lista personale. L'app attuale diventa la parte **Amministratore** e continua a funzionare come oggi.

**Fuori dalla 2.0:** registrazione libera, VLC per gli ospiti, download, richieste di titoli, commenti tra ospiti, notifiche, collegamento degli ospiti ad AniList, applicazione per TV.

## 2. Che cosa può fare chi

| | Amministratore | Ospite |
|---|---|---|
| Gestire lista, file, abbinamenti, impostazioni | Sì | No |
| Vedere il catalogo | Tutto | Solo titoli confermati, presenti sul NAS e non nascosti |
| Guardare | Browser e VLC | Solo browser |
| Lista, avanzamento, voto, note | I propri | I propri |
| Titoli "Con chi lo guardi" | Li sceglie | Li trova in **Insieme** |
| Creare o bloccare un accesso | Sì | No |
| Cambiare la password | La propria | La propria |

L'ospite **non** riceve mai: voti e note dell'amministratore, titoli fuori dal catalogo, nomi degli altri amici, percorsi e nomi dei file, stato di PC, NAS e AniList.

## 3. Che cosa dice il codice attuale

| Fatto | Conseguenza |
|---|---|
| Una sessione valida apre **tutte** le API, comprese rinomina ed eliminazione | Prima di creare il primo ospite serve un controllo dei ruoli: è la fase 1 |
| `visione` è letta da 24 query in 11 file (statistiche, AniList, confronto, spostamenti…) | Gli ospiti vanno in tabelle separate: con una colonna in più basterebbe una query dimenticata per mischiare le liste |
| L'avanzamento si scrive in pochi punti: `modificaVisione` e `ripristina` (`lista.ts`), confronto XML, rinumerazione delle stagioni | L'avanzamento condiviso si aggancia lì e copre da solo +1, VLC, lettore web e AniList |
| `file.collegamento` accetta qualsiasi file e restituisce il nome vero | Agli ospiti serve una rotta propria, che controlli il catalogo e taccia il nome |
| Il gettone di un video dura 12 ore e non sa di chi è | Va legato all'ospite, così un blocco lo annulla subito |
| Le password stanno in `accesso.json`, fuori dalle copie del database | Ci vanno anche quelle degli ospiti |

### I video si aprono davvero nel browser?

Misura in sola lettura su un campione di file reali.

1. **Gli anime sono quasi pronti**, salvo gli AVI. Molti film hanno audio AC3 o DTS e nel browser sarebbero muti: serve la fase 7, con VideoOptimizer.
2. Molti file sono HEVC. Si vedono sui dispositivi con decodifica hardware e browser recente, non ovunque.
3. Conta la velocità di **caricamento** della linea di casa: ogni video in visione ne occupa una parte.
4. Film e telefilm compaiono agli ospiti man mano che vengono confermati in "Abbina i file".

## 4. Accesso

1. **Chi sei?** Due scelte: **Amministratore** o **Ospite**. L'ultima usata su quel dispositivo resta selezionata.
2. **Amministratore:** solo la password, come oggi. **Ospite:** nome e password.
3. Errore uguale per nome inesistente, password sbagliata e accesso bloccato: "Nome o password non corretti". Così nessuno scopre quali nomi esistono.

**Creare un ospite.** Dal pannello Amici, **Attiva accesso** genera un invito valido una volta sola e per 7 giorni. L'amico lo apre e sceglie la propria password: l'amministratore non la conosce mai. Per una password dimenticata si crea un nuovo invito.

**Protezioni**
- Limite di tentativi per indirizzo di rete, come oggi, più un rallentamento per nome.
- Bloccare un ospite chiude subito sessioni e video aperti.
- L'invito sta dopo `#` nell'indirizzo: non finisce nei registri del server. Si salva solo la sua impronta.
- Il nome dell'amico è anche il nome utente. Se lo si cambia, l'app avvisa che cambia pure l'accesso.
- Gli ospiti arrivano da Internet: resta obbligatorio l'indirizzo HTTPS già attivo.

## 5. Regole per la lista e per i titoli insieme

### Lista personale
- Si aggiungono solo titoli del catalogo. Stati uguali a quelli attuali.
- Se un titolo sparisce dal NAS resta in lista con "Non più disponibile": avanzamento, voto e note non si perdono.
- Voto da 1 a 10. Le note si salvano da sole, con conferma visibile.

### Insieme
Un titolo compare quando l'amministratore sceglie l'amico in "Con chi lo guardi".

| Succede | Effetto per l'ospite |
|---|---|
| L'amministratore arriva all'episodio 8 | Chi era indietro passa a 8 |
| L'ospite era già al 10 | Resta a 10: non si torna mai indietro |
| L'amministratore preme Annulla | Si annulla solo ciò che era avanzato da solo, se l'ospite nel frattempo non ha toccato nulla |
| L'ospite va avanti per conto suo | L'avanzamento dell'amministratore **non** cambia; nella scheda legge "Giulia è all'episodio 10" |
| L'amministratore finisce la serie | Completata anche per l'ospite, senza voto |
| Pausa o abbandono dell'amministratore | Etichetta "In pausa" o "Interrotta"; lo stato personale non cambia |
| Il nome viene tolto da "Con chi lo guardi" | Il titolo esce da Insieme; avanzamento, voto e note restano nella lista personale |
| Il titolo non è sul NAS (visto su un sito) | Compare in Insieme con l'avanzamento, senza pulsante Guarda. È l'unica eccezione alla regola "solo NAS" |

L'ospite riconosce gli episodi segnati così: "Segnato dall'ultima visione insieme", con **Non l'ho visto** per tornare indietro. I rewatch insieme non fanno avanzare in automatico nella 2.0.

### Privacy tra amministratore e ospite
Per i titoli insieme l'amministratore vede avanzamento e voto. Le note non compaiono in nessuna schermata dell'amministratore, ma stanno nel database sul suo NAS: l'app lo dice chiaramente all'ospite.

## 6. Catalogo

Un titolo è visibile se è **confermato**, ha almeno un file sul **NAS** e non è nascosto.

- Impostazione per tipo: anime, film, telefilm, cartoni, spettacoli e documentari visibili; **video personali sempre esclusi**, senza interruttore generale.
- Interruttore **Visibile agli ospiti** nella scheda di ogni titolo.
- **Vedi come ospite:** l'amministratore controlla il risultato con i propri occhi.
- I titoli che il browser non apre restano nel catalogo con "Non disponibile nel browser", senza Guarda, e si possono filtrare.

## 7. Architettura

```
                    ┌ Amministratore ── app attuale ──── /api/*          (ruolo admin)
Accesso (ruolo) ────┤
                    └ Ospite ────────── app ospiti ───── /api/ospite/*   (ruolo ospite)
                                                             │
                              Fastify ── SQLite ── cartelle del NAS
```

- **Tutto vietato, salvo eccezioni.** Ogni rotta richiede l'amministratore, tranne `/api/ospite/*` e l'accesso. Una rotta futura nasce quindi chiusa agli ospiti. Un test prova **tutte** le rotte con una sessione ospite.
- **Risposte costruite da zero** per l'ospite, con i soli campi previsti: mai la risposta dell'amministratore ripulita.
- **L'ospite viene dalla sessione**, mai da un numero scritto nell'indirizzo: non può chiedere la lista di un altro.
- **Stesso indirizzo e stesso programma.** L'interfaccia ospiti si carica a parte e condivide palette, icone, copertine e lettore.
- **Lettore unico**, con il salvataggio della posizione passato da fuori. Per gli ospiti sparisce VLC.
- **Limite ai video contemporanei:** uno per ospite, tre in totale, modificabile. Protegge NAS e linea.

### Dati nuovi

```
accesso.json     sessioni degli ospiti separate da quelle dell'amministratore; per ogni ospite: impronta della password, invito, blocco
ospite_chiave    lega le credenziali all'amico con una chiave casuale
ospite_visione   amico, titolo, in lista, stato, episodio, voto, note, date, visione insieme
ospite_ripresa   punto in cui si è fermato il video
ospite_visto     diario degli episodi, con origine: guardato da sé oppure insieme
ospite_insieme   avanzamenti segnati da soli, con la posizione prima e dopo, per annullarli
catalogo_nascosto  titoli nascosti agli ospiti
```

Sono solo aggiunte: la versione 1 può ancora aprire lo stesso database, quindi si può tornare indietro. La sessione attuale dell'amministratore resta valida dopo l'aggiornamento.

## 8. Interfaccia

Regole prese da ui-ux-pro-max e adattate allo stile esistente:

- **Un solo invito principale in Home:** "Riprendi" con copertina grande. Sotto, i titoli da vedere insieme e le ultime aggiunte.
- **Quattro voci:** Home, Catalogo, La mia lista, Insieme. In alto sul PC, in basso sul telefono, con icona e testo. Il profilo sta nell'avatar.
- Indietro del telefono e link diretti funzionano su ogni schermata.
- Password con gestore delle password, incolla e "Mostra". Errori accanto al campo.
- Comandi di almeno 44 px, fuoco visibile, contrasto 4,5:1 in chiaro e scuro, movimento ridotto rispettato.
- Schermate vuote con spiegazione e azione.
- La tavolozza proposta dalla skill (nero e rosso) è scartata: resta quella dello zibellino, per non avere due app diverse.

**Lato amministratore:** il pannello Amici diventa **Amici e accessi** (stato, ultimo ingresso, invito, blocco), più l'interruttore di visibilità nelle schede e l'avanzamento degli amici nei titoli insieme.

## 9. Fasi

Gli ospiti restano **spenti** sul NAS fino alla fase 6: l'app di tutti i giorni non cambia mentre si lavora. Ogni fase si pubblica solo con i test superati e una copia dei dati.

| Fase | Contenuto | Fatta quando |
|---|---|---|
| **0. Progetto** | Questo documento, mockup, decisioni | **Completata il 24/12/2026** |
| **1. Ruoli e sicurezza** | Sessioni con ruolo, chiusura predefinita delle API, gettoni video legati a chi li chiede, tabelle nuove | **Costruita il 24/12/2026.** Un ospite di prova riceve un rifiuto da tutte le rotte dell'amministratore; per te non cambia nulla |
| **2. Accesso e inviti** | Scelta Amministratore/Ospite, inviti, blocco, cambio password, pannello Amici e accessi | **Costruita il 24/12/2026.** Un amico entra con l'invito, viene bloccato, rientra con uno nuovo |
| **3. Catalogo** | Interfaccia ospiti, Home, ricerca e filtri, schede, visibilità, "Vedi come ospite" | **Costruita il 24/12/2026.** L'ospite vede solo ciò che è confermato e visibile |
| **4. Lista personale** | Stati, voto, note, titoli non più disponibili | **Costruita il 24/12/2026.** Due ospiti hanno liste diverse e nessuno vede quella dell'altro |
| **5. Lettore** | Visione, ripresa, episodio successivo, avanzamento, limiti | **Costruita il 24/12/2026.** Un episodio iniziato sul PC riprende sul telefono. Provata con schermo da telefono simulato e video di prova: linea e dispositivi veri nella fase 6 |
| **6. Insieme** | Avanzamento condiviso, annullamento, avanzamento degli amici nella tua scheda | **Costruita e pubblicata il 24/12/2026.** Tutte le righe della tabella del capitolo 5 hanno un test. **Conclusa:** ospiti accesi, il primo amico è entrato e conferma che funziona |
| **7. Video con VideoOptimizer** | Prima il requisito di compatibilità, poi la soglia di peso; conversione dal PC; ritorno in Anime List | Un campione per ogni tipo di problema si vede e si sente nel browser **e** sulla TV, e i collegamenti restano intatti |
| **8. Rilascio 2.0** | Revisione di sicurezza, prova da fuori casa, guide IT/EN, screenshot, versione 2.0.0 | Pubblicata sul NAS e su GitHub, su tua richiesta |

Dipendenze: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8. La 7 modifica anche un altro progetto, **VideoOptimizer**, con test, versione e commit suoi.

### Fase 1: com'è fatta
- **Chiusura predefinita:** un ospite raggiunge solo ciò che sta sotto `/api/ospite/`. Una rotta nuova nasce chiusa, e il test legge l'elenco delle rotte dal server.
- **Identità dalla sessione:** l'ospite non può indicare un altro nome o numero. Eliminare l'amico chiude il suo accesso.
- **Video:** l'indirizzo dato a un ospite funziona solo insieme alla sua sessione; quello dell'amministratore resta apribile in VLC.
- **Sessioni separate:** la 1.0 non conosce i ruoli e avrebbe dato accesso completo agli ospiti. Tenendole a parte, si può tornare indietro di versione senza rischi.
- **Titoli seguiti da un ospite:** se l'amministratore toglie un titolo dalla propria lista, la scheda resta, con voto e note dell'ospite.
- **Verifica:** 110 test; su una copia dei dati del NAS, lista, statistiche, impostazioni e altri video identici alla 1.0, anche tornando alla 1.0 dopo il passaggio.

### Fase 2: com'è fatta
- **Interruttore:** gli ospiti si accendono con `ALM_OSPITI: "si"` nel contenitore. Finché è spento, accesso e pannello Amici restano quelli di prima e nessun ospite entra, nemmeno chi aveva già una sessione.
- **Invito:** vale 7 giorni e una volta sola. Uno nuovo annulla il precedente, ma la vecchia password funziona finché il nuovo non viene usato. Si salva solo l'impronta, quindi il link si vede una volta sola.
- **Da dove crearlo:** dall'indirizzo https. Creato da casa, il link funziona solo in casa e l'app lo segnala.
- **Blocco:** chiude sessioni, inviti e il video in corso. **Sblocca** riapre con la password di prima.
- **Credenziali e amico:** legate a una chiave casuale. SQLite può riusare il numero di un amico eliminato, e il nuovo ne avrebbe ereditato l'accesso.
- **Tentativi:** 5 per indirizzo ogni 15 minuti, contati a parte per amministratore e ospiti; dopo 10 errori sullo stesso nome, uno al minuto. L'ingresso riuscito di un ospite non azzera gli errori fatti sulla password dell'amministratore.
- **Password dell'amministratore azzerata** (`ALM_AZZERA_PASSWORD`): cancella anche gli accessi degli ospiti, che vanno reinvitati. Le loro liste restano.

### Fase 3: com'è fatta
- **Che cosa entra nel catalogo:** titoli nella lista dell'amministratore, con almeno un file sul NAS, di un tipo acceso e non nascosti. Gli amatoriali non entrano mai.
- **Comandi:** in Amici e accessi un interruttore per tipo, il numero di video insieme e **Vedi come ospite**, che non salva nulla. In ogni scheda **Visibile agli ospiti**, con il motivo quando un titolo non si vede comunque. Tutto compare solo a ospiti accesi.
- **Formati:** se di un episodio ci sono più file, vince quello che il browser apre. Il controllo guarda il tipo di file, non l'audio: per quello serve la fase 7.
- **Peso:** provato su una copia dei dati veri, il catalogo resta leggero e veloce.

### Fase 4: com'è fatta
- **Togliere un titolo** non cancella nulla: riaggiungendolo si ritrovano episodio, voto e note. Ogni modifica rapida ha **Annulla**.
- **Titolo sparito dal NAS:** resta in lista con "Non più disponibile".
- **Regole di avanzamento:** le stesse dell'amministratore, con un solo calcolo condiviso.

### Fase 5: com'è fatta
- **Lettore unico** per amministratore e ospiti. Per gli ospiti niente VLC, e il nome del file non esce mai.
- **Un video per ospite, vale l'ultimo aperto:** aprendo sul telefono, il PC si ferma e spiega perché. Il totale è 3, modificabile da 1 a 10; un posto fermo da 2 minuti si libera.
- **Verifica:** 169 test; prova nel browser con dati inventati, su PC e a 375 px, in chiaro e scuro.

### Fase 6: com'è fatta
- **Dove si aggancia:** a ogni modifica della visione dell'amministratore, quindi vale per +1, lettore, VLC, AniList, confronto con AnimeWorld e modifiche di più titoli.
- **Per chi:** solo per gli amici con un accesso. Per chi è un semplice nome non si scrive nulla.
- **Punto di partenza:** un titolo nuovo per l'ospite nasce dove si trova l'amministratore. Se lo seguiva già ed era indietro, si allinea.
- **Annulla:** di ogni avanzamento automatico si conserva la posizione prima e dopo. Si annulla solo se l'ospite è ancora esattamente lì e non ha aperto un video. Il tasto − dell'amministratore è una correzione sua e non riporta indietro nessuno.
- **Non l'ho visto:** toglie in una volta gli episodi della stessa serata (12 ore). L'avviso resta due settimane, o finché l'ospite va avanti.
- **Titoli nascosti, di un tipo spento o amatoriali:** non compaiono nemmeno in Insieme, anche scegliendo l'amico.
- **Rewatch:** compare con la sua etichetta e non fa avanzare.
- **Stagioni rinumerate:** gli episodi degli ospiti si spostano come quelli dell'amministratore.
- **Verifica:** 200 test. Su una copia dei dati veri le visioni restano identiche.

### Fase 7 in dettaglio: passaggio da VideoOptimizer

La conversione non si fa sul NAS e non si costruisce in Anime List: la fa VideoOptimizer sul PC, che ha già codifica su GPU, controllo della qualità, verifica e sostituzione con Cestino. Anime List segnala che cosa non va e riconosce i file sostituiti.

**Le due regole, in quest'ordine**
1. **Compatibilità: è un requisito.** Un file che il browser o la TV non leggono si converte **anche se non fa risparmiare spazio**.
2. **Peso: è un'ottimizzazione.** Vale solo tra risultati compatibili. Un risparmio non può mai peggiorare la compatibilità.

#### 7.1 Requisito di compatibilità
Una logica **TV + browser**, al posto di quella per la sola TV. Il formato resta quello già scelto: **HEVC Main 10 in MKV**.

| Elemento | Oggi in VideoOptimizer | Profilo TV + browser |
|---|---|---|
| Contenitore | MKV | MKV |
| H.264 8 bit, HEVC Main e Main 10 | Vanno bene | Vanno bene |
| DivX/Xvid, MPEG-2, VC-1, WMV | Vanno bene per la TV: basta metterli in MKV | **Da ricodificare**: il browser non li apre nemmeno in MKV |
| H.264 10 bit, AV1, HEVC 12 bit | Da ricodificare | Da ricodificare |
| Audio AC3, E-AC-3, DTS negli anime | Diventa AAC stereo | Invariato |
| Audio AC3, E-AC-3, DTS in film e serie | Resta originale: **muto nel browser** | **AAC stereo come prima traccia**, originale conservato come seconda per la TV |
| Sottotitoli dentro l'MKV | Conservati | Conservati, ma il browser non li mostra: contare i titoli che ne hanno bisogno prima di decidere |
| ISO | Non gestiti | Esclusi; elenco a parte, da estrarre a mano |

#### 7.2 Soglia di peso
Valori di partenza, già in uso e modificabili:

| Parametro | Valore | A che cosa serve |
|---|---|---|
| VMAF medio | almeno 95, nessuno spezzone sotto 93 | Nessuna perdita visibile |
| Risparmio minimo | 10% e 30 MB | Sotto, un file già compatibile non si ricodifica |
| Bitrate massimo per la visione da fuori | da fissare dopo aver misurato la linea | Segnala i film troppo pesanti |

#### 7.3 Decisione per ogni file

| Video compatibile | Audio compatibile | Risparmio oltre la soglia | Azione |
|---|---|---|---|
| No | Qualsiasi | **Non conta** | Ricodifica obbligatoria del video, audio sistemato |
| Sì | No | No | Solo audio: le immagini si copiano, rapido e senza perdita |
| Sì | No | Sì | Ricodifica e audio insieme, in un solo passaggio |
| Sì | Sì | Sì | Ricodifica |
| Sì | Sì | No | Nessuna modifica |

#### 7.4 Che cosa cambia in VideoOptimizer
- Una sola logica TV + browser al posto di quella per la sola TV (deciso il 24/12/2026).
- Oggi una ricodifica sotto la soglia viene **sempre** scartata a favore del remux: con il profilo nuovo non deve succedere quando il video è incompatibile.
- Film e serie **già ottimizzati** con audio non compatibile non vanno saltati: si rifà solo l'audio, come avviene già per gli anime.
- Colonna **Browser** in analisi e report (pronto, solo audio, da ricodificare, da gestire a mano) ed elenco esportabile.

#### 7.5 Che cosa cambia in Anime List
- Legge l'elenco di VideoOptimizer e segnala i titoli muti o non apribili, prima che un ospite li scopra. Dal nome del file si riconoscono solo AVI, ISO e WMV, non l'audio.
- **Pubblicato il 24/12/2026** (221 test). VideoOptimizer scrive da sé `videooptimizer.csv` nella cartella dati dell'app (`cartella_app` in `config.json`); l'app se ne accorge entro un minuto, rilegge le cartelle e poi l'elenco (`server/elenco.ts`). Nessun caricamento a mano. La tabella `problema_web` aggancia ogni avviso all'id del file, quindi segue rinomine e spostamenti. L'avviso si toglie da solo alla rilettura, se il file ha cambiato estensione o dimensione.
- Tre esiti: non si apre, senza audio, dipende dal dispositivo (H.264 10 bit, Vorbis, Opus). Se dello stesso episodio c'è una versione buona, non si segnala nulla.
- Amministratore: etichetta nella lista, filtro Dove > "Da convertire per il browser", riquadro nella scheda con episodi, motivo e cartelle. Ospite: ciò che non si apre risulta "Non disponibile nel browser"; se è muto, lo legge prima di premere Guarda.
- **Lingue (pubblicate il 24/12/2026):** scelta multipla fra Giapponese, Cinese e Altra lingua sottotitolata, Italiano, Inglese. Le sceglie l'amministratore; gli ospiti le leggono nella scheda e filtrano il catalogo.
  - Restano in `visione.lingua`, separate da virgole: i valori di prima (`sub`, `ita`) valgono senza conversione.
  - Confronto con i file (`server/lingue.ts`): tracce, oppure "SUB ITA"/"ITA" nel nome. Si segnalano lingue trovate e non indicate, e lingue indicate che mancano in alcuni episodi. "Inglese" da solo e senza sottotitoli non conta: spesso è un valore messo a caso da chi ha creato il file.
  - Novità: con sottotitolato e Italiano insieme si avvisa per la prima versione che esce.
- **Collegamenti:** quando un file cambia estensione, per gli anime il collegamento lo segue già alla rilettura delle cartelle. Per film e telefilm no: va esteso **prima** di sostituire gli originali.
- Avanzamento, voti e note non dipendono dai file e non cambiano.

#### 7.5 bis Stato (24/12/2026)
Passi 1 e 2 fatti in locale: collegamenti in Anime List (201 test), logica TV + web in VideoOptimizer 1.4.0 (27 test). Passo 4: 14 file veri, uno per tipo di problema, convertiti in `prova-campione` e riprodotti tutti in Edge; prova su TV e telefono superata. Modifica ai collegamenti pubblicata sul NAS il 24/12/2026.

**Decisioni del 24/12/2026**
- Film e serie: **AAC davanti e originale dietro**.
- **Una sola logica**, sempre TV + web: niente profili da scegliere. A ogni controllo prima la compatibilità, poi il peso.
- Nessun ordine imposto: l'archivio si converte **a cartelle parziali**, scelte di volta in volta.
- Nessun limite di bitrate. Sottotitoli dentro l'MKV: se serve, più avanti.

#### 7.6 Ordine di lavoro
1. Collegamenti di film e telefilm che seguono il cambio di estensione.
2. Profilo e regole in VideoOptimizer, con test su ogni riga della tabella 7.3.
3. **Scelta insieme dei parametri** 7.1 e 7.2, davanti ai numeri dell'analisi completa: quanti file, quanto spazio, quanto tempo.
4. Campione di 10-15 file: browser su PC e telefono, TV, dispositivo di un ospite.
5. Conversione a cartelle parziali, nell'ordine che si preferisce.
6. Sostituzione dal pulsante di VideoOptimizer, con la tua conferma: gli originali vanno nel Cestino.

L'HEVC non si apre su ogni dispositivo: il profilo si prova su quelli degli ospiti, e dove manca l'app lo dice con chiarezza.

### Rischi

| Rischio | Contromisura |
|---|---|
| Una rotta dimenticata aperta agli ospiti | Chiusura predefinita e test automatico su tutte le rotte |
| Password debole di un amico | Minimo 10 caratteri, limite di tentativi, blocco immediato |
| Linea o NAS saturi | Limite ai video contemporanei, prova reale nella fase 5 |
| Una conversione rovina o scollega un video | Verifica, campione e Cestino di VideoOptimizer; collegamenti sistemati prima delle sostituzioni |
| Tornando alla 1.0 un ospite diventa amministratore | Sessioni degli ospiti separate, con un test dedicato |
| Un aggiornamento rovina la lista | `npm run nas` copia prima i dati in `backup/<data e ora>`, li verifica e si ferma se non riesce; tabelle solo aggiunte |
| Un ospite salva un video dal browser | Non si può impedire del tutto: dare accesso solo a persone fidate |
| Diritti d'autore | Mostrare ad altri le proprie copie può non essere consentito: accesso su invito, mai pubblico, scelta che resta all'amministratore |

## 10. Decisioni

Confermate il 24/12/2026. Il mockup le segue già.

| # | Domanda | Decisione |
|---|---|---|
| 1 | Chi sceglie la password dell'ospite? | L'amico, tramite invito |
| 2 | Se l'ospite va avanti da solo in una serie insieme, avanzi anche tu? | No, vedi solo a che punto è |
| 3 | Un titolo insieme ma non sul NAS compare all'ospite? | Sì, solo in Insieme e senza Guarda |
| 4 | Vedi voti e note dell'ospite? | Voti dei titoli insieme sì, note no |
| 5 | Come rendere compatibili i video? | Con VideoOptimizer, dopo la fase 6: prima la compatibilità, poi la soglia di peso |

**Decisi il 24/12/2026:** doppia traccia audio, nessun limite di bitrate, sottotitoli rimandati.

## Lettore con comandi propri (24 dicembre 2026)

Chiesto dall'utente dopo la fase 6: scelta di audio, sottotitoli e velocità, uguale per amministratore e ospiti, su PC e telefono.

- **Comandi dell'app** al posto di quelli del browser, anche a schermo intero (`web/Comandi.tsx`): pausa, ±10 secondi, posizione, volume su PC, sottotitoli sì/no, menu, schermo intero. Tasti: spazio, frecce, F, C, M.
- **Tracce lette dal server** (`server/contenitore.ts`) da MKV e MP4, senza ffmpeg nel contenitore.
- **Scelta dell'audio senza ricodifica:** il browser suona la prima traccia che conosce, quindi il server gli manda gli stessi byte con le altre tracce rese irriconoscibili (`?audio=N`). La lunghezza non cambia e il file non si tocca. Cambiando lingua il video si ricarica e riparte dallo stesso punto.
- **Sottotitoli di testo** (SRT, ASS, mov_text) mostrati da noi, senza stili tranne il corsivo e la posizione in alto. Se l'indice del file non li contiene si scorre tutto il file, dal punto che si sta guardando. Quelli fatti di immagini restano solo per VLC.
- **Solo cartelli** accesi da soli quando si ascolta in italiano e il file li contiene (italiani, o senza lingua dichiarata).
- **Scelte ricordate per serie** e per persona, sul server (`preferenza_video`): audio, velocità, e sottotitoli distinti per lingua ascoltata. La dimensione dei sottotitoli (piccoli, medi, grandi) vale invece per il dispositivo.
- **Lingua mancante:** si indica in VideoOptimizer e arriva con la colonna «Lingue indicate» dell'elenco.
- Fuori per ora: salto della sigla e anteprima sulla barra.
- Provato in Chrome su PC e con schermo da telefono simulato. Provato poi su un telefono vero.

## Fase 8: rilascio 2.0.0 (24 dicembre 2026)

**Revisione di sicurezza**, sul codice raggiungibile da Internet. Già a posto: rotte chiuse agli ospiti per impostazione, credenziali separate, cookie non leggibile dagli script, indirizzi dei video casuali e legati alla sessione, contenitori senza privilegi, nessuna dipendenza con problemi noti. Aggiunti:

- Un errore imprevisto non mostra più agli ospiti il messaggio interno, che poteva nominare cartelle e file.
- La password dell'amministratore, da fuori, dopo 30 prove sbagliate accetta una prova al minuto da qualunque indirizzo. In casa non vale.
- I sottotitoli seguono la regola di un video per volta.
- La pagina accetta script solo da sé stessa (`Content-Security-Policy`), quindi il codice del tema sta in `tema.js`.
- I motori di ricerca non indicizzano l'app.

**Prova da fuori**, sull'indirizzo pubblico: https valido, TLS vecchi rifiutati, http rimandato a https, porta in chiaro chiusa, ogni dato chiede la password.

**Limite accettato:** chi conosce il nome di un ospite può rallentarne l'ingresso provando password sbagliate (una prova al minuto dopo dieci errori). Chi è già dentro non se ne accorge.
