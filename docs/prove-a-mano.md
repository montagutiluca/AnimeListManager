# Prove a mano prima di un rilascio

`npm run verifica` controlla da solo tipi, prove, compilazione e pagine in un browser vero, con dati inventati. `npm run nas` lo esegue sempre e non pubblica se qualcosa fallisce. Serve Edge o Chrome installato.

Qui c'è solo ciò che va guardato da una persona. Circa 10 minuti.

## Prima di pubblicare, sul PC

- [ ] Tema chiaro e tema scuro: lista, scheda di un titolo, catalogo degli ospiti. I testi si leggono e niente si sovrappone.
- [ ] Da tastiera: Tab raggiunge i comandi e si vede dove sei; Esc chiude una finestra alla volta.
- [ ] Le schermate toccate da questa versione, da PC e da telefono.

## Dopo la pubblicazione e il riavvio del contenitore

- [ ] La lista si apre, i conteggi sono quelli di prima e una scheda mostra i suoi file.
- [ ] Da ospite, in una finestra anonima: ingresso, un titolo aggiunto e poi tolto, uscita.
- [ ] Dal PC: un episodio parte nel browser, con audio e sottotitoli; lo stesso episodio parte in VLC.
- [ ] Lettore a schermo intero: i comandi compaiono e il passaggio all'episodio successivo non esce dallo schermo intero.
- [ ] Dal telefono, fuori casa con la rete mobile: la pagina si apre in HTTPS e un video parte.
- [ ] L'aiutante sul PC risulta collegato in Impostazioni.

Se qualcosa non va, i dati di prima sono in `backup/<data e ora>`.
