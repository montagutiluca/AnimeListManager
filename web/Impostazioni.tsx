import { useEffect, useState, type FormEvent } from 'react'
import { chiama, tempo } from './api.ts'
import { Finestra, useAzione } from './Pannelli.tsx'
import { Icona } from './Icone.tsx'
import { Pezzo } from './Pezzo.tsx'
import { TELEFONO, scegliSchermo, useSchermo } from './schermo.ts'
import type { StatoAccesso } from './Ingresso.tsx'

interface StatoPc { serve: boolean; nome: string | null; collegato: boolean }

interface Compatibilita { letto_il: number | null; chiusi: number; muti: number; forse: number; errore: string | null }

interface Dati {
  tmdb: { presente: boolean; inCorso: boolean; fatti: number; totale: number; errore: string | null }
  anime: number; conSinossi: number; conEpisodi: number
}

export function Impostazioni({ chiudi, carica, anilist, confronta }: { confronta: () => void; chiudi: () => void; carica: () => Promise<void>; anilist: () => void }) {
  const [dati, setDati] = useState<Dati | null>(null)
  const [chiave, setChiave] = useState('')
  const [accesso, setAccesso] = useState<StatoAccesso | null>(null)
  const [pc, setPc] = useState<StatoPc | null>(null)
  const [codice, setCodice] = useState('')
  const schermo = useSchermo()
  const [notaAccesso, setNotaAccesso] = useState('')
  const { errore, occupato, esegui } = useAzione(carica)
  const leggi = async () => setDati(await chiama<Dati>('GET', '/impostazioni'))
  useEffect(() => { void esegui(async () => { await leggi(); setAccesso(await chiama<StatoAccesso>('GET', '/accesso')) }) }, [])
  const leggiPc = async () => setPc(await chiama<StatoPc>('GET', '/aiutante'))
  // Lo stato del PC cambia da solo: si aggiorna finché la finestra è aperta.
  useEffect(() => {
    leggiPc().catch(() => {})
    const t = setInterval(() => leggiPc().catch(() => {}), 3000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => { if (pc?.collegato) setCodice('') }, [pc?.collegato, pc?.nome])
  const cambiaPassword = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const modulo = e.currentTarget
    const d = new FormData(modulo)
    setNotaAccesso('')
    void esegui(async () => {
      await chiama('PUT', '/accesso/password', { attuale: d.get('attuale'), nuova: d.get('nuova') })
      modulo.reset()
      setNotaAccesso('Password cambiata. Gli altri dispositivi devono rientrare.')
    })
  }
  const [web, setWeb] = useState<Compatibilita | null>(null)
  useEffect(() => { chiama<Compatibilita>('GET', '/compatibilita').then(setWeb, () => {}) }, [])
  const inCorso = dati?.tmdb.inCorso
  useEffect(() => {
    if (!inCorso) return
    const t = setInterval(() => { leggi().catch(() => {}) }, 1500)
    return () => { clearInterval(t); void carica() }
  }, [inCorso])

  const salva = (e: FormEvent) => {
    e.preventDefault()
    if (!chiave.trim()) return
    void esegui(async () => { await chiama('PUT', '/impostazioni/tmdb', { chiave }); setChiave(''); await leggi() })
  }
  return (
    <Finestra titolo="Impostazioni" chiudi={chiudi}>
      {errore}
      <Pezzo titolo="Schede in italiano" aperto={dati !== null && !dati.tmdb.presente} grave={Boolean(dati?.tmdb.errore)}
        stato={dati ? dati.tmdb.errore ? 'Aggiornamento interrotto' : inCorso ? 'Scarico i testi…' : dati.tmdb.presente ? 'Chiave TMDB attiva' : 'Serve la chiave TMDB' : undefined}>
        <p>Sinossi ed episodi in italiano arrivano da TMDB, che richiede una chiave personale gratuita.</p>
        {dati && !dati.tmdb.presente && (
          <ol className="passi">
            <li>Crea un account su <a href="https://www.themoviedb.org/signup" target="_blank" rel="noreferrer">themoviedb.org<Icona nome="esterno" /></a>, se non lo hai.</li>
            <li>Apri la <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noreferrer">pagina delle chiavi API<Icona nome="esterno" /></a> e richiedi una chiave per uso personale.</li>
            <li>Copia la chiave API e incollala qui sotto.</li>
          </ol>
        )}
        <form className="riga" onSubmit={salva}>
          <label>{dati?.tmdb.presente ? 'Sostituisci la chiave' : 'Chiave API'}
            <input type="password" autoComplete="off" spellCheck={false} value={chiave} onChange={(e) => setChiave(e.target.value)} />
          </label>
          <button className="primario" disabled={occupato || !chiave.trim()}>Salva</button>
        </form>
        {dati?.tmdb.presente && <>
          <p className="riuscito">Chiave salvata nell'app.</p>
          {inCorso
            ? <div role="status">
                <label>Scarico i testi{dati.tmdb.totale > 0 && `: ${dati.tmdb.fatti} di ${dati.tmdb.totale}`}
                  <progress max={dati.tmdb.totale || undefined} value={dati.tmdb.totale ? dati.tmdb.fatti : undefined} />
                </label>
                <p className="tenue">Puoi chiudere questa finestra e continuare a usare l'app.</p>
              </div>
            : <p>Su {dati.anime} anime, {dati.conSinossi} hanno la sinossi in italiano e {dati.conEpisodi} l'elenco degli episodi.</p>}
          {dati.tmdb.errore && <p className="errore" role="alert">L'ultimo aggiornamento si è interrotto: {dati.tmdb.errore}</p>}
          <div className="azioni">
            <button disabled={occupato || inCorso} onClick={() => esegui(async () => { await chiama('POST', '/impostazioni/tmdb/aggiorna'); await leggi() })}>Aggiorna ora</button>
            <button disabled={occupato || inCorso} onClick={() => esegui(async () => { await chiama('PUT', '/impostazioni/tmdb', { chiave: '' }); await leggi() })}>Rimuovi la chiave</button>
          </div>
        </>}
        <p className="tenue">Questo prodotto usa l'API di TMDB ma non è approvato né certificato da TMDB.</p>
      </Pezzo>
      <Pezzo titolo="Audio, video e lingue dei file" grave={Boolean(web?.errore)} stato={web ? web.errore ? 'Elenco non letto' : web.letto_il ? `Elenco aggiornato ${tempo(web.letto_il)}` : 'Nessun elenco' : undefined}>
        <p>VideoOptimizer sa quali file nel browser sono muti o non si aprono, e in che lingua sono le tracce. A ogni «Aggiorna scansione e report» consegna l'elenco all'app, che lo legge da sola entro un minuto.</p>
        {web?.letto_il ? <>
          <p role="status">{web.chiusi + web.muti + web.forse === 0 ? 'Nessun file da convertire' : [`${web.chiusi} file non si aprono`, `${web.muti} senza audio`, web.forse > 0 && `${web.forse} dipendono dal dispositivo`].filter(Boolean).join(', ')}.</p>
          <p className="tenue">Elenco aggiornato {tempo(web.letto_il)}. Nella lista li trovi con il filtro Dove, «Da convertire per il browser».</p>
        </> : web && !web.errore && <p className="tenue">Non è ancora arrivato nessun elenco: in VideoOptimizer va indicata la cartella dei dati dell'app.</p>}
        {web?.errore && <p className="errore" role="alert">L'ultimo elenco non è stato letto: {web.errore}</p>}
      </Pezzo>
      <Pezzo titolo="AniList" stato="Lista uguale da tutte e due le parti">
        <p>Tiene uguali la tua lista qui e quella su AniList: un episodio segnato da una parte arriva anche dall'altra.</p>
        <div className="azioni"><button onClick={anilist}><Icona nome="ripeti" />Apri AniList</button></div>
      </Pezzo>
      {pc?.serve && !TELEFONO && <Pezzo titolo="Video da questo computer" stato="Nel browser; VLC di riserva">
        <fieldset className="schermi">
          <legend>I video si aprono nel browser. «Apri in VLC» lo apre</legend>
          <label><input type="radio" name="schermo" checked={schermo === 'qui'} onChange={() => scegliSchermo('qui')} /><span>Su questo computer<small>Per il portatile, anche fuori casa. Si scarica un piccolo file che apre il video in VLC. Solo file sul NAS.</small></span></label>
          <label><input type="radio" name="schermo" checked={schermo === 'vlc'} onChange={() => scegliSchermo('vlc')} /><span>Su {pc.nome ?? 'PC di casa'}<small>Per il PC dove gira l'aiutante. Apre anche i file che stanno solo sul PC.</small></span></label>
        </fieldset>
        <p className="tenue">La scelta vale solo per questo browser.</p>
      </Pezzo>}
      {pc?.serve && <Pezzo titolo="Collegamento con il PC" stato={!pc.nome ? 'Nessun PC collegato' : pc.collegato ? `${pc.nome}: collegato` : `${pc.nome}: spento`}>
        <p>L'aiutante sul PC apre i video in VLC e le cartelle, e comunica l'elenco dei file della sua cartella.</p>
        {pc.nome && <p className={pc.collegato ? 'riuscito' : 'tenue'} role="status">{pc.nome}: {pc.collegato ? 'collegato' : 'spento, oppure aiutante chiuso'}</p>}
        {codice && <ol className="passi">
          <li>Sul PC apri il terminale nella cartella di Anime List Manager e scrivi <code>npm run aiutante</code>.</li>
          <li>Quando lo chiede, inserisci questo codice, valido 10 minuti: <strong className="codice">{codice}</strong></li>
        </ol>}
        <div className="azioni">
          <button disabled={occupato} onClick={() => esegui(async () => setCodice((await chiama<{ codice: string }>('POST', '/aiutante/codice')).codice))}>{pc.nome ? 'Collega un altro PC al suo posto' : 'Crea un codice'}</button>
          {pc.nome && <button disabled={occupato} onClick={() => esegui(async () => { await chiama('DELETE', '/aiutante'); await leggiPc() })}>Scollega</button>}
        </div>
      </Pezzo>}
      {accesso?.attivo && <Pezzo titolo="Accesso" stato="Password e uscita">
        <form onSubmit={cambiaPassword} className="modulo">
          <label>Password attuale<input type="password" name="attuale" autoComplete="current-password" required maxLength={200} /></label>
          <label>Nuova password (almeno 10 caratteri)<input type="password" name="nuova" autoComplete="new-password" required minLength={10} maxLength={200} /></label>
          <div className="azioni">
            <button disabled={occupato}>Cambia password</button>
            <button type="button" disabled={occupato} onClick={async () => { await chiama('POST', '/accesso/esci').catch(() => {}); location.assign('/') }}>Esci da questo dispositivo</button>
          </div>
        </form>
        {notaAccesso && <p className="riuscito" role="status">{notaAccesso}</p>}
      </Pezzo>}
      <Pezzo titolo="Confronta con AnimeWorld" stato="Da un file XML">
        <p>Legge la lista scaricata da AnimeWorld e mostra le differenze con questa.</p>
        <div className="azioni"><button onClick={confronta}><Icona nome="confronta" />Apri il confronto</button></div>
      </Pezzo>
    </Finestra>
  )
}
