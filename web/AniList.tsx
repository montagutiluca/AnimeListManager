import { useEffect, useState, type FormEvent } from 'react'
import { chiama, data, tempo } from './api.ts'
import { Finestra, useAzione } from './Pannelli.tsx'
import { Icona } from './Icone.tsx'

type StatoAL = 'CURRENT' | 'PLANNING' | 'COMPLETED' | 'DROPPED' | 'PAUSED' | 'REPEATING'
interface Voce { stato: StatoAL; episodio: number; volte: number; voto?: number | null }
interface Sospeso { anilistId: number; titolo: string; manca: 'app' | 'anilist'; animeId: number | null }
interface Dati {
  indirizzo: string; utente: { nome: string; scade: number | null } | null; avviata: boolean; voti: boolean; privato: boolean
  scaduto: boolean; errore: string | null; ultimo: number | null; fermi: number; sospesi: Sospeso[]
  inCorso: boolean; fatti: number; totale: number; rifiutate: { titolo: string; motivo: string }[]
  registro: { id: number; il: number; titolo: string; tipo: 'arrivato' | 'conflitto'; prima: Voce | null; dopo: Voce; animeId: number | null }[]
}
interface Anteprima {
  nuove: Partial<Record<StatoAL, number>>; uguali: number; minuti: number
  diverse: { anilistId: number; animeId: number; titolo: string; app: Voce; anilist: Voce }[]
  soloAnilist: { anilistId: number; titolo: string; dati: Voce }[]
}

const NOMI: Record<StatoAL, string> = { CURRENT: 'In corso', COMPLETED: 'Completato', PAUSED: 'In pausa', DROPPED: 'Droppato', PLANNING: 'Da guardare', REPEATING: 'Rewatch in corso' }
const ORDINE: StatoAL[] = ['CURRENT', 'REPEATING', 'COMPLETED', 'PAUSED', 'DROPPED', 'PLANNING']
const descrivi = (v: Voce) => [
  `${NOMI[v.stato]}, ep. ${v.episodio}`, v.volte > 0 && (v.volte === 1 ? '1 rewatch' : `${v.volte} rewatch`), v.voto && `voto ${v.voto}`,
].filter(Boolean).join(', ')

function Opzioni({ voti, privato, occupato, cambia }: { voti: boolean; privato: boolean; occupato: boolean; cambia: (o: { voti?: boolean; privato?: boolean }) => void }) {
  return (
    <fieldset className="schermi">
      <legend>Che cosa inviare</legend>
      <label><input type="checkbox" checked={voti} disabled={occupato} onChange={(e) => cambia({ voti: e.target.checked })} /><span>Sincronizza anche i voti<small>Stato, episodi e numero di rewatch ci sono sempre.</small></span></label>
      <label><input type="checkbox" checked={privato} disabled={occupato} onChange={(e) => cambia({ privato: e.target.checked })} /><span>Voci private<small>Le vedi solo tu. Senza la spunta le vede chi apre il tuo profilo AniList.</small></span></label>
    </fieldset>
  )
}

export function AniList({ chiudi, carica, apri }: { chiudi: () => void; carica: () => Promise<void>; apri: (animeId: number) => void }) {
  const [dati, setDati] = useState<Dati | null>(null)
  const [codice, setCodice] = useState('')
  const [anteprima, setAnteprima] = useState<Anteprima | null>(null)
  const [nuovi, setNuovi] = useState(new Set<number>())
  const [scelte, setScelte] = useState({ voti: true, privato: true })
  const [scollega, setScollega] = useState(false)
  const [elimina, setElimina] = useState<number | null>(null)
  const { errore, occupato, esegui } = useAzione(carica)
  const leggi = async () => setDati(await chiama<Dati>('GET', '/anilist'))
  const fai = (metodo: string, url: string, corpo?: unknown) => esegui(async () => { setDati(await chiama<Dati>(metodo, `/anilist${url}`, corpo)); return true })

  useEffect(() => { void esegui(leggi) }, [])
  const inCorso = dati?.inCorso
  useEffect(() => {
    if (!inCorso) return
    const t = setInterval(() => { leggi().catch(() => {}) }, 1500)
    return () => { clearInterval(t); void carica() }
  }, [inCorso])

  const collega = (e: FormEvent) => {
    e.preventDefault()
    void fai('PUT', '/codice', { codice }).then((ok) => { if (ok) { setCodice(''); setAnteprima(null) } })
  }
  const guarda = () => esegui(async () => { setAnteprima(await chiama<Anteprima>('GET', '/anilist/anteprima')); setNuovi(new Set()) })
  const avvia = () => fai('POST', '/avvia', { ...scelte, nuovi: [...nuovi] }).then((ok) => { if (ok) setAnteprima(null) })
  const daMandare = anteprima ? Object.values(anteprima.nuove).reduce((a, b) => a + b, 0) : 0
  const serveCodice = dati && (!dati.utente || dati.scaduto)

  return (
    <Finestra titolo="AniList" chiudi={chiudi} larga>
      {errore}
      {!dati && !errore && <p role="status">Carico…</p>}

      {serveCodice && <section>
        <h3>{dati.scaduto ? 'Rinnova il collegamento' : 'Collega il tuo profilo'}</h3>
        <ol className="passi">
          <li><a href={dati.indirizzo} target="_blank" rel="noreferrer">Apri AniList<Icona nome="esterno" /></a>, accedi se serve e autorizza l'app.</li>
          <li>Copia tutto il codice che compare, molto lungo, e incollalo qui sotto.</li>
        </ol>
        <form className="riga" onSubmit={collega}>
          <label>Codice di AniList
            <input type="password" autoComplete="off" spellCheck={false} value={codice} onChange={(e) => setCodice(e.target.value)} />
          </label>
          <button className="primario" disabled={occupato || !codice.trim()}>Collega</button>
        </form>
        <p className="tenue">Il codice vale un anno e permette di modificare il tuo profilo: resta sul NAS e non va dato a nessuno.</p>
      </section>}

      {dati?.utente && !dati.scaduto && !dati.avviata && <section>
        <h3>Primo invio</h3>
        <p>Collegato come <strong>{dati.utente.nome}</strong>. Al primo invio vale la lista dell'app: dove i dati sono diversi, quelli su AniList vengono sostituiti.</p>
        {!anteprima && <div className="azioni"><button className="primario" disabled={occupato} onClick={guarda}>{occupato ? 'Confronto…' : 'Mostra che cosa cambia'}</button></div>}
        {anteprima && <>
          <p>
            <strong>{daMandare} da aggiungere su AniList</strong>, {anteprima.diverse.length} da aggiornare, {anteprima.uguali} già uguali, {anteprima.soloAnilist.length} solo su AniList.
          </p>
          {daMandare > 0 && <p className="tenue">Da aggiungere: {ORDINE.filter((s) => anteprima.nuove[s]).map((s) => `${NOMI[s].toLowerCase()} ${anteprima.nuove[s]}`).join(', ')}.</p>}
          <Opzioni {...scelte} occupato={occupato} cambia={(o) => setScelte({ ...scelte, ...o })} />
          <p className="tenue">Amici, note, date, file e link non vengono inviati. La scelta "private" vale per le voci aggiunte dall'app; quelle già su AniList restano come sono.</p>
          {anteprima.diverse.length > 0 && <>
            <h4>Da aggiornare su AniList</h4>
            <ul className="righe scorrevole">
              {anteprima.diverse.map((d) => (
                <li key={d.anilistId}><span>{d.titolo}<small>Su AniList: {descrivi(d.anilist)}</small><small>Nell'app: {descrivi(d.app)}</small></span></li>
              ))}
            </ul>
            <p className="tenue">Se nell'app manca il voto, si prende quello di AniList.</p>
          </>}
          {anteprima.soloAnilist.length > 0 && <>
            <h4>Solo su AniList</h4>
            <p className="tenue">Spunta quelli da aggiungere anche all'app. Gli altri restano su AniList così come sono.</p>
            <div className="azioni">
              <button onClick={() => setNuovi(new Set(anteprima.soloAnilist.map((x) => x.anilistId)))}>Seleziona tutti</button>
              <button onClick={() => setNuovi(new Set())}>Deseleziona tutti</button>
            </div>
            <ul className="righe scorrevole">
              {anteprima.soloAnilist.map((x) => (
                <li key={x.anilistId}>
                  <label className="scelta">
                    <input type="checkbox" checked={nuovi.has(x.anilistId)} disabled={occupato} onChange={(e) => {
                      const n = new Set(nuovi)
                      e.target.checked ? n.add(x.anilistId) : n.delete(x.anilistId)
                      setNuovi(n)
                    }} />
                    <span>{x.titolo}<small>{descrivi(x.dati)}</small></span>
                  </label>
                </li>
              ))}
            </ul>
          </>}
          <div className="conferma">
            <button className="primario" disabled={occupato} onClick={avvia}>Avvia la sincronizzazione</button>
            {anteprima.minuti > 1 && <span className="tenue">Circa {anteprima.minuti} minuti, in sottofondo</span>}
          </div>
        </>}
      </section>}

      {dati?.utente && !dati.scaduto && dati.avviata && <section>
        <p className="riuscito">Collegato come {dati.utente.nome}.{dati.utente.scade && ` Il collegamento vale fino al ${data(dati.utente.scade)}.`}</p>
        {dati.inCorso
          ? <div role="status">
              <label>{dati.totale > 0 ? `Invio ad AniList: ${dati.fatti} di ${dati.totale}` : 'Leggo la lista su AniList'}
                <progress max={dati.totale || undefined} value={dati.totale ? dati.fatti : undefined} />
              </label>
              {dati.totale > 20 && <p className="tenue">AniList accetta poche richieste al minuto. Puoi chiudere questa finestra: l'invio continua da solo.</p>}
            </div>
          : <>
              <p>{dati.ultimo ? `Ultimo controllo: ${tempo(dati.ultimo)}.` : 'Nessun controllo dall\'ultimo avvio.'} Le modifiche fatte qui partono entro un minuto; quelle su AniList arrivano entro 15.</p>
              <div className="azioni"><button disabled={occupato} onClick={() => fai('POST', '/sincronizza', { molte: false })}><Icona nome="ripeti" />Sincronizza ora</button></div>
            </>}
        {dati.errore && !dati.inCorso && <p className="errore" role="alert">L'ultima sincronizzazione si è interrotta: {dati.errore}. Riprova da sola tra qualche minuto.</p>}
      </section>}

      {dati && dati.fermi > 0 && !dati.inCorso && <section>
        <h3>Molti cambiamenti da AniList</h3>
        <p>Su AniList sono cambiate {dati.fermi} voci tutte insieme. Per sicurezza non le ho portate nell'app: controlla il tuo profilo, poi decidi.</p>
        <div className="azioni"><button disabled={occupato} onClick={() => fai('POST', '/sincronizza', { molte: true })}>Porta {dati.fermi} cambiamenti nell'app</button></div>
      </section>}

      {dati && dati.sospesi.length > 0 && <section>
        <h3>Eliminati da una parte sola</h3>
        <ul className="righe scorrevole">
          {dati.sospesi.map((x) => (
            <li key={x.anilistId} className="sospeso">
              <span>{x.titolo}<small>{x.manca === 'app' ? 'Non è più nell\'app, ma è ancora su AniList' : 'Non è più su AniList, ma è ancora nell\'app'}</small></span>
              <span className="azioni">
                <button disabled={occupato || dati.inCorso} onClick={() => fai('POST', `/voci/${x.anilistId}`, { come: 'rimetti' })}>{x.manca === 'app' ? 'Rimetti nell\'app' : 'Rimetti su AniList'}</button>
                {x.manca === 'anilist'
                  ? <button onClick={() => apri(x.animeId!)}>Apri la scheda</button>
                  : elimina === x.anilistId
                    ? <button className="pericolo" disabled={occupato || dati.inCorso} onClick={() => fai('POST', `/voci/${x.anilistId}`, { come: 'elimina' })}>Conferma: elimina da AniList</button>
                    : <button onClick={() => setElimina(x.anilistId)}>Elimina da AniList</button>}
              </span>
            </li>
          ))}
        </ul>
      </section>}

      {dati && dati.rifiutate.length > 0 && <section>
        <h3>Non sincronizzati</h3>
        <ul className="righe scorrevole">{dati.rifiutate.map((x) => <li key={x.titolo}><span>{x.titolo}<small>{x.motivo}</small></span></li>)}</ul>
      </section>}

      {dati && dati.registro.length > 0 && <section>
        <h3>Ultimi cambiamenti</h3>
        <ul className="righe scorrevole">
          {dati.registro.map((r) => (
            <li key={r.id}>
              <span>
                {r.animeId ? <button className="collegamento" onClick={() => apri(r.animeId!)}>{r.titolo}</button> : r.titolo}
                {r.tipo === 'arrivato'
                  ? <small>{r.prima ? `Da AniList: ${descrivi(r.dopo)}. Prima: ${descrivi(r.prima)}` : `Aggiunto da AniList: ${descrivi(r.dopo)}`}</small>
                  : <small>Cambiato da entrambe le parti: tenuto il dato dell'app ({descrivi(r.dopo)}) al posto di quello di AniList ({descrivi(r.prima!)})</small>}
              </span>
              <small>{tempo(r.il)}</small>
            </li>
          ))}
        </ul>
      </section>}

      {dati?.utente && <section>
        {dati.avviata && !dati.scaduto && <Opzioni voti={dati.voti} privato={dati.privato} occupato={occupato || dati.inCorso} cambia={(o) => fai('PUT', '/opzioni', o)} />}
        <div className="azioni">
          {scollega
            ? <><span>Le due liste restano come sono, ma smettono di aggiornarsi.</span>
                <button className="pericolo" disabled={occupato} onClick={() => fai('DELETE', '').then(() => { setScollega(false); setAnteprima(null) })}>Scollega</button>
                <button onClick={() => setScollega(false)}>Annulla</button></>
            : <button onClick={() => setScollega(true)}>Scollega AniList</button>}
        </div>
      </section>}
    </Finestra>
  )
}
