import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { STATI, chiama, infoAnime, nomeEpisodi, nomeStato, nomeTipo, orologio, sigla, unico, type Dati, type Lingua, type Stato } from './api.ts'
import { Icona } from './Icone.tsx'
import { Lettore } from './Lettore.tsx'
import { successivo } from './dopo.ts'
import { LIBERI, TIPI_CATALOGO, attivi, leggiDove, ordina, passa, scriviDove, type Dove, type Filtri } from './filtri.ts'
import { Finestra } from './Pannelli.tsx'
import { BarraRicerca, Esito, Nessuno, SoloWeb } from './Ricerca.tsx'
import { SchedaOspite } from './SchedaOspite.tsx'
import { Tema } from './Tema.tsx'

/*
 * L'app degli amici: Home, Catalogo, La mia lista e Insieme.
 * Pagina, titolo aperto e filtri stanno nell'indirizzo (vedi filtri.ts): Indietro e i link diretti funzionano ovunque.
 */

export interface Posizione { stato: Stato; episodio: number; iniziata_il: number | null; finita_il: number | null; vista_il: number | null }
export interface Mia extends Posizione {
  voto: number | null; note: string
  ripresa: { secondi: number; durata: number } | null
  /** Il prossimo episodio, se è sul NAS. */
  /** `avviso`: si apre, ma forse senza audio o non su tutti i dispositivi. */
  prossimo: { episodio: number; fino: number; web: boolean; avviso?: 'muto' | 'forse' | null; speciale?: Speciale } | null
  /** Speciali iniziati o visti. */
  speciali?: { id: number; visto: boolean; secondi: number; durata: number }[]
}
export interface Titolo extends Dati { id: number; tipo: NonNullable<Dati['tipo']>; romaji: string | null; inglese: string | null; generi: string[]; web: boolean; lingue?: Lingua[] }
export interface Voce extends Titolo { disponibile: boolean; mia: Mia }
/** Un titolo guardato con l'amministratore: a che punto è lui, e che cosa è stato segnato da solo. */
export interface Insieme { stato: Stato; episodio: number; rewatch: boolean; segnato: { da: number; a: number } | null }
export interface VoceInsieme extends Voce { inLista: boolean; insieme: Insieme }

const PAGINE = [
  { id: 'home', nome: 'Home', icona: 'casa' },
  { id: 'catalogo', nome: 'Catalogo', icona: 'griglia' },
  { id: 'lista', nome: 'La mia lista', icona: 'lista' },
  { id: 'insieme', nome: 'Insieme', icona: 'amici' },
] as const
/** `vedi`: l'elenco in cui è finito il titolo. */
interface Avviso { testo: string; errore?: boolean; vedi?: Stato; annulla?: () => void }
/** Uno speciale non ha un numero: si apre e si segna con il suo id. `nome` manca se il file non ha un titolo. */
export interface Speciale { id: number; nome: string | null }
const loSpeciale = (s: Speciale) => (s.nome ? `lo speciale ${s.nome}` : 'lo speciale')
/** Da mettere dopo un verbo: "Guarda lo speciale Il ponte". */
const nomeSeguente = (t: Titolo, mia: Mia) => (mia.prossimo?.speciale ? loSpeciale(mia.prossimo.speciale) : nomeEpisodi(t, Math.min(mia.episodio + 1, t.episodi ?? Infinity)))
interface Aperto { titolo: Titolo; episodio: number; fino: number; speciale?: Speciale; prima: Posizione }
const NUOVA: Posizione = { stato: 'da_guardare', episodio: 0, iniziata_il: null, finita_il: null, vista_il: null }
const posizione = ({ stato, episodio, iniziata_il, finita_il, vista_il }: Posizione): Posizione => ({ stato, episodio, iniziata_il, finita_il, vista_il })

export interface Azioni {
  apri: (id: number) => void
  guarda: (t: Titolo, episodio: number, fino: number, speciale?: Speciale) => void
  aggiungi: (t: Titolo) => void
  /** Chiede conferma, poi toglie dalla lista. */
  togli: (t: Titolo) => void
  avanza: (v: Voce) => void
  nonVisto: (v: VoceInsieme) => void
}

export function AppOspite({ anteprima }: { anteprima: boolean }) {
  const [dati, setDati] = useState<{ nome: string; catalogo: Titolo[]; lista: Voce[]; insieme: VoceInsieme[] } | null>(null)
  const [guasto, setGuasto] = useState('')
  const [dove, setDove] = useState(() => leggiDove(location.hash))
  /** `volta`: riaperta subito dopo "Tieni" la finestra è nuova, e la chiusura in ritardo di quella vecchia non la tocca. */
  const [daTogliere, setDaTogliere] = useState<{ t: Titolo; volta: number } | null>(null)
  const [avviso, setAvviso] = useState<Avviso | null>(null)
  const [video, setVideo] = useState<Aperto | null>(null)
  const corpo = useRef<HTMLElement>(null)

  const carica = useCallback(async () => {
    try {
      const [io, c, l, i] = await Promise.all([
        anteprima ? { nome: 'ospite' } : chiama<{ nome: string }>('GET', '/ospite/io'),
        chiama<{ titoli: Titolo[] }>('GET', `${anteprima ? '/come-ospite' : '/ospite'}/catalogo`),
        anteprima ? { titoli: [] } : chiama<{ titoli: Voce[] }>('GET', '/ospite/lista'),
        anteprima ? { titoli: [] } : chiama<{ titoli: VoceInsieme[] }>('GET', '/ospite/insieme'),
      ])
      setDati({ nome: io.nome, catalogo: c.titoli, lista: l.titoli, insieme: i.titoli })
      setGuasto('')
    } catch (e) { setGuasto((e as Error).message) }
  }, [anteprima])
  const ricarica = useCallback(async () => {
    if (anteprima) return
    const [l, i] = await Promise.all([chiama<{ titoli: Voce[] }>('GET', '/ospite/lista'), chiama<{ titoli: VoceInsieme[] }>('GET', '/ospite/insieme')])
    setDati((d) => d && { ...d, lista: l.titoli, insieme: i.titoli })
  }, [anteprima])
  useEffect(() => { void carica() }, [carica])
  useEffect(() => {
    // Ricaricando la pagina il lettore non c'è più.
    if (history.state?.lettore) history.replaceState(null, '')
    const cambia = () => { setDove(leggiDove(location.hash)); if (!history.state?.lettore) setVideo(null) }
    // Tornando all'app: intanto si può aver guardato qualcosa da un altro dispositivo.
    const torna = () => { if (!document.hidden) void ricarica().catch(() => {}) }
    // Una visione insieme può segnare episodi anche mentre l'app è aperta.
    const ogni = setInterval(torna, 60_000)
    addEventListener('popstate', cambia)
    document.addEventListener('visibilitychange', torna)
    return () => { clearInterval(ogni); removeEventListener('popstate', cambia); document.removeEventListener('visibilitychange', torna) }
  }, [ricarica])
  useEffect(() => {
    if (!avviso || avviso.errore) return
    const t = setTimeout(() => setAvviso(null), avviso.annulla ? 8000 : 4000)
    return () => clearTimeout(t)
  }, [avviso])
  const primo = useRef(true)
  useEffect(() => {
    document.title = `${dove.pagina === 'profilo' ? 'Profilo' : PAGINE.find((p) => p.id === dove.pagina)!.nome} · Anime List Manager`
    if (primo.current) { primo.current = false; return }
    scrollTo(0, 0)
    // Chi sta scrivendo nella ricerca passa dalla Home al Catalogo senza perdere il cursore.
    if (!document.activeElement?.matches('.barra-cerca input')) corpo.current?.focus({ preventScroll: true })
  }, [dove.pagina])

  // Cambiando pagina dal menu, ogni pagina ritrova la sua ricerca.
  const ricordate = useRef(new Map<string, string>())
  useEffect(() => { ricordate.current.set(dove.pagina, scriviDove({ ...dove, titolo: null })) }, [dove])
  /** Cambia ricerca, filtri o stato senza riempire la cronologia; solo il passaggio dalla Home al Catalogo si può annullare con Indietro. */
  const vai = (nuovo: Dove) => {
    try { history[nuovo.pagina === dove.pagina ? 'replaceState' : 'pushState'](nuovo.pagina === dove.pagina ? history.state : null, '', scriviDove(nuovo)) } catch { /* Troppe modifiche in pochi secondi: l'indirizzo si aggiorna alla prossima. */ }
    setDove(nuovo)
  }
  const filtra = (f: Partial<Filtri>) => {
    if (dove.pagina !== 'home') return vai({ ...dove, filtri: { ...dove.filtri, ...f } })
    if (f.q?.trim()) { setAvviso(null); vai({ pagina: 'catalogo', titolo: null, filtri: { ...LIBERI, q: f.q }, stato: null }) }
  }

  const mie = useMemo(() => new Map(dati?.lista.map((v) => [v.id, v.mia])), [dati?.lista])
  const insieme = useMemo(() => new Map(dati?.insieme.map((v) => [v.id, v])), [dati?.insieme])

  const prova = async (fn: () => Promise<void>) => {
    if (anteprima) return setAvviso({ testo: 'È un\'anteprima: qui non si guarda e non si salva nulla.' })
    try { await fn() } catch (e) { setAvviso({ testo: (e as Error).message, errore: true }) }
  }
  const premuto = useRef<HTMLElement | null>(null)
  const inArrivo = useRef(new Set<number>())
  const rimetti = (id: number, p: Posizione, speciale?: Speciale) => () => void prova(async () => {
    if (speciale) await chiama('POST', `/ospite/lista/${id}/speciale`, { speciale: speciale.id, visto: false })
    await chiama('PUT', `/ospite/lista/${id}/posizione`, posizione(p))
    await ricarica()
    setAvviso(null)
  })
  const azioni: Azioni = {
    apri: (id) => { const d = { ...dove, titolo: id }; history.pushState({ scheda: true }, '', scriviDove(d)); setAvviso(null); setDove(d) },
    guarda: (titolo, episodio, fino, speciale) => void prova(async () => {
      if (!history.state?.lettore) history.pushState({ ...history.state, lettore: true }, '')
      setAvviso(null)
      setVideo({ titolo, episodio, fino, speciale, prima: mie.get(titolo.id) ?? insieme.get(titolo.id)?.mia ?? NUOVA })
    }),
    aggiungi: (t) => void prova(async () => {
      // Un doppio clic vale uno.
      if (inArrivo.current.has(t.id)) return
      inArrivo.current.add(t.id)
      try {
        const { stato, prima } = await chiama<{ stato: Stato; prima: Posizione | null }>('POST', '/ospite/lista', { id: t.id })
        await ricarica()
        setAvviso({ testo: `${t.titolo}: aggiunto a "${nomeStato(stato)}"`, vedi: stato, annulla: () => void prova(async () => {
          // Era già stato in lista: prima di toglierlo ritrova il suo avanzamento.
          if (prima) await chiama('PUT', `/ospite/lista/${t.id}/posizione`, prima)
          await chiama('DELETE', `/ospite/lista/${t.id}`)
          await ricarica()
          setAvviso(null)
        }) })
      } finally { inArrivo.current.delete(t.id) }
    }),
    togli: (t) => { setAvviso(null); premuto.current = document.activeElement as HTMLElement; setDaTogliere((p) => ({ t, volta: (p?.volta ?? 0) + 1 })) },
    avanza: (v) => void prova(async () => {
      const speciale = v.mia.prossimo?.speciale
      if (speciale) {
        await chiama('POST', `/ospite/lista/${v.id}/speciale`, { speciale: speciale.id, visto: true })
        await ricarica()
        return setAvviso({ testo: `${v.titolo}: visto ${loSpeciale(speciale)}`, annulla: rimetti(v.id, v.mia, speciale) })
      }
      const n = v.mia.episodio + 1
      // Già all'ultimo episodio, ma non ancora segnata come completata.
      const ultimo = v.episodi !== null && n > v.episodi
      await chiama('PATCH', `/ospite/lista/${v.id}`, ultimo ? { stato: 'completato' } : { episodio: n })
      await ricarica()
      setAvviso({ testo: ultimo || n === v.episodi ? `${v.titolo}: completato` : `${v.titolo}: ${sigla(v, n)} visto`, annulla: rimetti(v.id, v.mia) })
    }),
    nonVisto: (v) => void prova(async () => {
      await chiama('POST', `/ospite/lista/${v.id}/non-visto`)
      await ricarica()
      const n = v.insieme.segnato!.da - 1
      setAvviso({ testo: unico(v) ? `${v.titolo}: torna da vedere` : n ? `${v.titolo}: sei di nuovo all'episodio ${sigla(v, n)}` : `${v.titolo}: torni all'inizio`, annulla: v.inLista ? rimetti(v.id, v.mia) : undefined })
    }),
  }
  const chiudiScheda = () => {
    setAvviso(null)
    if (history.state?.scheda) return history.back()
    const d = { ...dove, titolo: null }
    history.replaceState(null, '', scriviDove(d))
    setDove(d)
  }
  const togli = async (t: Titolo) => {
    const p = mie.get(t.id)
    await chiama('DELETE', `/ospite/lista/${t.id}`)
    setDaTogliere(null)
    await ricarica().catch(() => {})
    if (dove.titolo !== null) chiudiScheda()
    // Il pulsante premuto può essere sparito con la sua riga o con la scheda; su iPhone toccarlo non gli dà il fuoco.
    const fuoco = premuto.current
    setTimeout(() => (fuoco?.isConnected && fuoco !== document.body ? fuoco : corpo.current)?.focus({ preventScroll: true }), 50)
    setAvviso({ testo: `${t.titolo}: tolto dalla lista`, annulla: p && (() => void prova(async () => {
      await chiama('POST', '/ospite/lista', { id: t.id })
      await chiama('PUT', `/ospite/lista/${t.id}/posizione`, posizione(p))
      await ricarica()
      setAvviso(null)
    })) })
  }
  const vedi = (s: Stato) => { setAvviso(null); location.hash = scriviDove({ pagina: 'lista', titolo: null, filtri: LIBERI, stato: s }) }
  const chiudiVideo = () => {
    if (history.state?.lettore) history.back()
    else setVideo(null)
    void ricarica().catch(() => {})
  }
  const visto = (v: Aperto) => async (segnato: boolean) => {
    await ricarica().catch(() => {})
    if (segnato) setAvviso({
      testo: v.speciale ? `Segnato visto ${loSpeciale(v.speciale)}` : unico(v.titolo) ? `${v.titolo.titolo}: segnato visto` : v.fino > v.episodio ? `Episodi ${sigla(v.titolo, v.episodio)}-${sigla(v.titolo, v.fino)} segnati visti` : `Episodio ${sigla(v.titolo, v.episodio)} segnato visto`,
      annulla: rimetti(v.titolo.id, v.prima, v.speciale),
    })
  }

  const messaggio = (
    <div className={`avviso ${avviso?.errore ? 'errore' : ''}`} role="status">
      {avviso && <>
        <span>{avviso.testo}</span>
        {avviso.vedi && <button onClick={() => vedi(avviso.vedi!)}>Vedi</button>}
        {avviso.annulla && <button onClick={avviso.annulla}>Annulla</button>}
        {avviso.errore && <button onClick={() => setAvviso(null)}>Chiudi</button>}
      </>}
    </div>
  )
  const voci = PAGINE.map((p) => <a key={p.id} href={ricordate.current.get(p.id) ?? `#/${p.id}`} aria-current={dove.pagina === p.id ? 'page' : undefined}><Icona nome={p.icona} />{p.nome}</a>)
  // Gli episodi del titolo aperto: servono a proporre quello dopo, anche quando se ne riguarda uno.
  const [suoi, setSuoi] = useState<{ titolo: number; usciti: number | null; file: { episodio: number; fino: number; web: boolean }[] | 'ignoto'; speciali?: { id: number; dopo: number; stagione: number | null; titolo: string | null; web: boolean }[] } | null>(null)
  const titoloAperto = video?.titolo.id
  useEffect(() => {
    if (titoloAperto === undefined) return
    let vale = true
    chiama<{ usciti?: number | null; speciali?: { id: number; dopo: number; stagione: number | null; titolo: string | null; web: boolean }[]; presenti: { numero: number; fino: number; web: boolean }[] }>('GET', `/ospite/titoli/${titoloAperto}`)
      .then((d) => { if (vale) setSuoi({ titolo: titoloAperto, usciti: d.usciti ?? null, speciali: d.speciali, file: d.presenti.map(({ numero, fino, web }) => ({ episodio: numero, fino, web })) }) }, () => { if (vale) setSuoi({ titolo: titoloAperto, usciti: null, file: 'ignoto' }) })
    return () => { vale = false }
  }, [titoloAperto, video?.episodio])
  const letti = suoi && suoi.titolo === titoloAperto ? suoi : null
  const segue = video && !unico(video.titolo) && video.titolo.episodi !== 1 ? successivo(letti?.file ?? 'cerco', { ...video, speciale: video.speciale?.id }, { speciali: letti?.speciali, episodi: video.titolo.episodi, usciti: letti?.usciti ?? null }) : null

  return (
    <div className="ospite">
      <a className="salta" href="#contenuto" onClick={(e) => { e.preventDefault(); corpo.current?.focus() }}>Vai al contenuto</a>
      {anteprima && <div className="fascia" role="region" aria-label="Anteprima"><span>Stai vedendo l'app come un ospite.</span><button onClick={() => location.assign('/')}>Torna alla tua app</button></div>}
      <header>
        <a className="marchio" href="#/home"><img src="/marchio.svg" alt="Anime List Manager" width="212" height="56" /></a>
        <nav className="voci" aria-label="Sezioni">{voci}</nav>
        <Tema />
        {dati && <a className="avatar" href="#/profilo" aria-label={`Il tuo profilo, ${dati.nome}`} aria-current={dove.pagina === 'profilo' ? 'page' : undefined}>{dati.nome[0].toUpperCase()}</a>}
      </header>
      <main id="contenuto" ref={corpo} tabIndex={-1}>
        {guasto && <div className="guasto"><p role="alert">{guasto}</p><button onClick={carica}>Riprova</button></div>}
        {!dati && !guasto && <p role="status">Carico il catalogo…</p>}
        {dati && (dove.pagina === 'home' || dove.pagina === 'catalogo') && <Esplora {...dati} inHome={dove.pagina === 'home'} mie={mie} azioni={azioni} filtri={dove.filtri} filtra={filtra} />}
        {dati && dove.pagina === 'lista' && <Lista voci={dati.lista} insieme={insieme} scelto={dove.stato} setStato={(stato) => vai({ ...dove, stato })} azioni={azioni} filtri={dove.filtri} filtra={filtra} />}
        {dati && dove.pagina === 'insieme' && <PaginaInsieme voci={dati.insieme} anteprima={anteprima} azioni={azioni} />}
        {dati && dove.pagina === 'profilo' && <Profilo nome={dati.nome} anteprima={anteprima} />}
      </main>
      <nav className="basso" aria-label="Sezioni">{voci}</nav>
      {dati && dove.titolo !== null && (
        <SchedaOspite key={dove.titolo} id={dove.titolo} fonte={anteprima ? '/come-ospite' : '/ospite'} noto={dati.lista.find((t) => t.id === dove.titolo) ?? insieme.get(dove.titolo) ?? dati.catalogo.find((t) => t.id === dove.titolo)}
          mia={mie.get(dove.titolo) ?? null} insieme={insieme.get(dove.titolo) ?? null} azioni={azioni} chiudi={chiudiScheda} ricarica={ricarica} messaggio={video ? null : messaggio}
          noteSalvate={(note) => setDati((d) => d && { ...d, lista: d.lista.map((v) => (v.id === dove.titolo ? { ...v, mia: { ...v.mia, note } } : v)) })} />
      )}
      {daTogliere && mie.has(daTogliere.t.id) && <Togliere key={daTogliere.volta} t={daTogliere.t} mia={mie.get(daTogliere.t.id)!} insieme={insieme.has(daTogliere.t.id)} togli={() => togli(daTogliere.t)} chiudi={() => setDaTogliere(null)} />}
      {video && <Lettore anime={video.titolo} aperto={{ file: video.speciale?.id ?? video.titolo.id, episodio: video.episodio, fino: video.fino, inizio: 0, speciale: video.speciale && { id: video.speciale.id, nome: video.speciale.nome ?? 'senza titolo' } }}
        collega={() => chiama('POST', `/ospite/titoli/${video.titolo.id}/apri`, video.speciale ? { speciale: video.speciale.id } : { episodio: video.episodio })} preferenze={`/ospite/titoli/${video.titolo.id}/preferenze`} salvataggio={`/ospite/titoli/${video.titolo.id}/video`} conta={false}
        chiuso={(url) => void fetch('/api/ospite/video/chiuso', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) }).catch(() => {})}
        visto={visto(video)} chiudi={chiudiVideo} passaAVlc={null} avanti={segue && { episodio: segue.episodio, speciale: segue.speciale && (segue.speciale.titolo ?? 'senza titolo'), perche: segue.perche, apri: () => { if (segue.speciale) azioni.guarda(video.titolo, segue.episodio, segue.episodio, { id: segue.speciale.id, nome: segue.speciale.titolo }); else if (segue.file) azioni.guarda(video.titolo, segue.episodio, segue.file.fino) } }}
        nota={!video.speciale && video.prima.stato !== 'completato' && video.episodio > video.prima.episodio + 1 ? `Sei all'episodio ${sigla(video.titolo, video.prima.episodio + 1)}: guardando questo l'avanzamento non cambia.` : undefined} messaggio={messaggio} />}
      {dove.titolo === null && !video && messaggio}
    </div>
  )
}

/** Pulsante principale di un titolo, oppure perché non si può guardare. */
export function Guarda({ t, mia, disponibile, prossimo, primo, azioni, corto }: {
  t: Titolo; mia: Mia | null; disponibile: boolean; prossimo: Mia['prossimo']; primo?: Mia['prossimo']; azioni: Azioni; corto?: boolean
}) {
  const no = (testo: string) => (corto ? null : <p className="tenue">{testo}</p>)
  if (!disponibile) return no('Non più disponibile sul NAS.')
  if (!t.web) return no('Non disponibile nel browser: il file è in un formato che i browser non leggono.')
  if (mia?.stato === 'completato') return corto || !primo?.web ? null : <button onClick={() => azioni.guarda(t, primo.episodio, primo.fino)}><Icona nome="play" />Guarda di nuovo</button>
  const n = (mia?.episodio ?? 0) + 1
  if (!prossimo) return no(`${unico(t) ? 'Il video' : `L'episodio ${sigla(t, n)}`} non è sul NAS.`)
  if (!prossimo.web) return no(`${unico(t) ? 'Il video' : `L'episodio ${sigla(t, n)}`} è in un formato che i browser non leggono.`)
  const quale = prossimo.speciale ? loSpeciale(prossimo.speciale) : nomeEpisodi(t, prossimo.episodio, prossimo.fino)
  const vai = () => azioni.guarda(t, prossimo.episodio, prossimo.fino, prossimo.speciale)
  return corto ? <button className="guarda" aria-label={`Guarda ${quale} di ${t.titolo}`} onClick={vai}><Icona nome="play" piena /></button>
    : <><button className="primario" onClick={vai}><Icona nome="play" piena />{mia?.ripresa ? 'Riprendi' : 'Guarda'} {quale}</button>{prossimo.avviso && <AvvisoVideo tipo={prossimo.avviso} />}</>
}

const AvvisoVideo = ({ tipo }: { tipo: 'muto' | 'forse' }) => <p className="nota-video">{tipo === 'muto' ? 'Attenzione: in molti browser questo video è senza audio.' : 'Attenzione: su alcuni dispositivi questo video può non aprirsi. Se succede, prova da un computer.'}</p>

const Copertina = ({ t, l, a }: { t: Titolo; l: number; a: number }) => <img src={t.copertina ?? undefined} alt="" loading="lazy" width={l} height={a} />

function Barra({ t, mia }: { t: Titolo; mia: Mia }) {
  const parte = mia.ripresa ? mia.ripresa.secondi / mia.ripresa.durata : 0
  if (unico(t) || !t.episodi) return mia.ripresa ? <div className="barra-ep" role="img" aria-label={`Visto per il ${Math.round(parte * 100)}%`}><i style={{ width: `${parte * 100}%` }} /></div> : null
  return <div className="barra-ep" role="img" aria-label={`${mia.episodio} episodi visti su ${t.episodi}`}><i style={{ width: `${(mia.episodio + parte) / t.episodi * 100}%` }} /></div>
}

/** Copertine a righe piene: quante ne stanno in `righe` file alla larghezza di adesso. */
function Righe({ titoli, righe, mie, azioni }: { titoli: Titolo[]; righe: number; mie: Map<number, Mia>; azioni: Azioni }) {
  const ref = useRef<HTMLUListElement>(null)
  const [colonne, setColonne] = useState(2)
  useLayoutEffect(() => {
    const misura = () => setColonne(getComputedStyle(ref.current!).gridTemplateColumns.split(' ').length)
    misura()
    const o = new ResizeObserver(misura)
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [])
  const n = Math.min(titoli.length, colonne * righe)
  return <ul ref={ref} className="griglia catalogo">{titoli.slice(0, n > colonne ? n - n % colonne : n).map((t) => <Carta key={t.id} t={t} mia={mie.get(t.id)} azioni={azioni} />)}</ul>
}

function Home({ nome, catalogo, lista, insieme, mie, azioni }: { nome: string; catalogo: Titolo[]; lista: Voce[]; insieme: VoceInsieme[]; mie: Map<number, Mia>; azioni: Azioni }) {
  // La lista arriva già dai titoli toccati per ultimi.
  const [v, ...altri] = lista.filter((x) => x.mia.stato === 'in_corso' && x.disponibile && x.mia.prossimo?.web)
  const con = daVedere(insieme)
  const scelti = lista.filter((x) => x.mia.stato === 'da_guardare' && x.disponibile)
  return (
    <>
      {v ? (
        <section className="riprendi" aria-label="Riprendi">
          <Copertina t={v} l={210} a={315} />
          <div className="testo">
            <div className="titoli">
              <p className="tenue">{v.mia.ripresa ? 'Riprendi da dove eri' : 'Continua'}</p>
              <h1>{v.titolo}</h1>
              <p>{unico(v) ? nomeTipo(v.tipo) : v.mia.prossimo?.speciale ? `Speciale${v.mia.prossimo.speciale.nome ? `: ${v.mia.prossimo.speciale.nome}` : ''}` : `Episodio ${sigla(v, v.mia.episodio + 1)}${v.episodi && !v.stagioni ? ` di ${v.episodi}` : ''}`}{v.mia.ripresa && `, da ${orologio(v.mia.ripresa.secondi)}`}</p>
              <Barra t={v} mia={v.mia} />
            </div>
            <div className="azioni"><Guarda t={v} mia={v.mia} disponibile prossimo={v.mia.prossimo} azioni={azioni} /><button onClick={() => azioni.apri(v.id)}>Scheda</button></div>
          </div>
        </section>
      ) : (
        <section className="intro"><h1>Ciao {nome}</h1><p className="tenue">{scelti.length ? `Hai ${scelti.length === 1 ? '1 titolo' : `${scelti.length} titoli`} da guardare: comincia da qui.` : catalogo.length ? 'Cerca un titolo o scegline uno tra gli ultimi arrivi: poi lo ritrovi qui.' : 'Per ora non c\'è nulla da guardare. Torna più avanti.'}</p></section>
      )}
      {con.length > 0 && (
        <section className="blocco-o">
          <div className="capo-o"><h2>Da vedere insieme</h2><a href="#/insieme">Vedi tutti</a></div>
          <ul className="insieme">{con.slice(0, 2).map((t) => <CartaInsieme key={t.id} v={t} azioni={azioni} />)}</ul>
        </section>
      )}
      {altri.length > 0 && (
        <section className="blocco-o">
          <div className="capo-o"><h2>Continua a guardare</h2><a href="#/lista?stato=in_corso">Vedi tutti</a></div>
          <Righe titoli={altri} righe={1} mie={mie} azioni={azioni} />
        </section>
      )}
      {scelti.length > 0 && (
        <section className="blocco-o">
          <div className="capo-o"><h2>Da guardare</h2><a href="#/lista?stato=da_guardare">Vedi tutti</a></div>
          <Righe titoli={scelti} righe={1} mie={mie} azioni={azioni} />
        </section>
      )}
      {catalogo.length > 0 && (
        <section className="blocco-o">
          <div className="capo-o"><h2>Ultimi arrivi sul NAS</h2><a href="#/catalogo">Tutto il catalogo</a></div>
          <Righe titoli={catalogo} righe={2} mie={mie} azioni={azioni} />
        </section>
      )}
    </>
  )
}

function Carta({ t, mia, azioni }: { t: Titolo; mia: Mia | undefined; azioni: Azioni }) {
  return (
    <li>
      <button className="apri" onClick={() => azioni.apri(t.id)}>
        <span className="copertina"><Copertina t={t} l={200} a={300} />{!t.web && <span className="manca-web">Non disponibile nel browser</span>}</span>
        <span className="nome"><strong>{t.titolo}</strong><small>{infoAnime(t)}</small></span>
      </button>
      {mia ? <button className="in-lista" onClick={() => azioni.togli(t)} aria-label={`${t.titolo} è in "${nomeStato(mia.stato)}": togli dalla lista`}>
        <span className="ora"><Icona nome="spunta" />{nomeStato(mia.stato)}</span><span className="via"><Icona nome="chiudi" />Togli</span>
      </button>
        : <button onClick={() => azioni.aggiungi(t)} aria-label={`Aggiungi ${t.titolo} ai titoli da guardare`}><Icona nome="piu" />Da guardare</button>}
    </li>
  )
}

/**
 * Home e Catalogo insieme: il campo di ricerca è lo stesso elemento in tutte e due, così scrivendo in Home
 * si passa al Catalogo senza perdere il cursore, né la tastiera del telefono.
 */
function Esplora({ inHome, filtri, filtra, ...resto }: { inHome: boolean; nome: string; catalogo: Titolo[]; lista: Voce[]; insieme: VoceInsieme[]; mie: Map<number, Mia>; azioni: Azioni; filtri: Filtri; filtra: (f: Partial<Filtri>) => void }) {
  const { catalogo: titoli, mie, azioni } = resto
  const scelti = useDeferredValue(filtri)
  const trovati = useMemo(() => ordina(titoli.filter((t) => passa(t, scelti)), scelti.ordine), [titoli, scelti])
  const tipi = TIPI_CATALOGO.filter(([id]) => id === filtri.tipo || titoli.some((t) => t.tipo === id))
  return (
    <>
      {!inHome && <Intro titolo="Catalogo" testo={titoli.length ? undefined : 'Tutto quello che puoi guardare dal NAS.'} />}
      {titoli.length > 0 && (
        <section className="blocco-o" aria-label={inHome ? 'Ricerca' : 'Titoli'}>
          <BarraRicerca testo={inHome ? 'Cerca tra tutti i titoli' : 'Cerca nel catalogo'} dove={inHome ? null : 'catalogo'} titoli={titoli} filtri={filtri} filtra={filtra} trovati={trovati.length} />
          {!inHome && <>
            <div className="riga-tipi">
              {tipi.length > 1 && <div className="tipi-o" role="group" aria-label="Tipo">
                {[['', 'Tutti'] as const, ...tipi].map(([id, nome]) => <button key={id} aria-pressed={filtri.tipo === id} onClick={() => filtra({ tipo: id })}>{nome}</button>)}
              </div>}
              <div className="solo-pc"><SoloWeb titoli={titoli} filtri={filtri} filtra={filtra} /></div>
            </div>
            <Esito n={trovati.length} filtri={filtri} filtra={filtra} tipi />
            {trovati.length ? <ul className="griglia catalogo">{trovati.map((t) => <Carta key={t.id} t={t} mia={mie.get(t.id)} azioni={azioni} />)}</ul>
              : <Nessuno filtri={scelti} filtra={filtra} senza={titoli.filter((t) => passa(t, { ...LIBERI, q: scelti.q })).length} />}
          </>}
        </section>
      )}
      {inHome ? <Home {...resto} /> : !titoli.length && <div className="vuoto riquadro-vuoto"><p>Per ora non c'è nulla da guardare. Torna più avanti.</p></div>}
    </>
  )
}

const Intro = ({ titolo, testo }: { titolo: string; testo?: string }) => <div className="intro"><h1>{titolo}</h1>{testo && <p className="tenue">{testo}</p>}</div>

/** Che cosa ritrova chi toglie un titolo e poi lo aggiunge di nuovo. */
export const seTorna = (mia: Mia, insieme: boolean) => mia.stato === 'completato' && !insieme ? 'Se lo aggiungi di nuovo riparte dall\'inizio, con voto e note.' : 'Se lo aggiungi di nuovo, ritrovi episodio, voto e note.'

function Togliere({ t, mia, insieme, togli, chiudi }: { t: Titolo; mia: Mia; insieme: boolean; togli: () => Promise<void>; chiudi: () => void }) {
  const [occupato, setOccupato] = useState(false)
  const [errore, setErrore] = useState('')
  const vai = async () => {
    setOccupato(true)
    setErrore('')
    // Tolto il titolo, questa finestra sparisce da sola.
    try { await togli() } catch (e) { setErrore((e as Error).message); setOccupato(false) }
  }
  return (
    <Finestra titolo="Togliere dalla lista?" chiudi={chiudi}>
      <p><strong>{t.titolo}</strong> è in "{nomeStato(mia.stato)}".</p>
      <p className="tenue">{seTorna(mia, insieme)}</p>
      {errore && <p className="errore" role="alert">{errore}</p>}
      <div className="azioni">
        <button data-fuoco onClick={(e) => e.currentTarget.closest('dialog')!.close()}>Tieni</button>
        <button className="pericolo" disabled={occupato} onClick={vai}><Icona nome="elimina" />Togli</button>
      </div>
    </Finestra>
  )
}

function Lista({ voci, insieme, scelto, setStato, azioni, filtri, filtra }: { voci: Voce[]; insieme: Map<number, VoceInsieme>; scelto: Stato | null; setStato: (s: Stato) => void; azioni: Azioni; filtri: Filtri; filtra: (f: Partial<Filtri>) => void }) {
  // Finché non se ne sceglie uno, si apre il primo elenco che contiene titoli.
  const [iniziale] = useState<Stato>(() => STATI.find((s) => voci.some((v) => v.mia.stato === s.id))?.id ?? 'in_corso')
  const stato = scelto ?? iniziale
  const stati = useRef<HTMLDivElement>(null)
  // Sul telefono gli stati scorrono di lato: quello aperto deve vedersi.
  // Le graffe servono: nei browser recenti scrollIntoView restituisce una promessa, e React la scambierebbe per la funzione di pulizia.
  useEffect(() => { stati.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [stato])
  const scelti = useDeferredValue(filtri)
  const trovate = useMemo(() => ordina(voci.filter((v) => passa(v, scelti)), scelti.ordine, (v) => v.mia.voto), [voci, scelti])
  const inStato = (s: Stato) => trovate.filter((v) => v.mia.stato === s)
  const sue = inStato(stato)
  const cerca = filtri.q.trim() !== '' || attivi(filtri).length > 0
  const altrove = STATI.filter((s) => s.id !== stato && inStato(s.id).length)
  return (
    <>
      <Intro titolo="La mia lista" testo="Chi ti ha invitato vede solo i titoli che guardate insieme." />
      <section className="blocco-o" aria-label={nomeStato(stato)}>
        {(voci.length > 0 || cerca) && <BarraRicerca testo="Cerca nella tua lista" dove="lista" titoli={voci} filtri={filtri} filtra={filtra} trovati={sue.length} />}
        <div className="stati" role="group" aria-label="Stato" ref={stati}>
          {STATI.map((s) => <button key={s.id} aria-pressed={stato === s.id} onClick={() => setStato(s.id)}>{s.nome} <span>{inStato(s.id).length}</span></button>)}
        </div>
        {cerca && <Esito n={sue.length} filtri={filtri} filtra={filtra} />}
        {sue.length ? <ul className="lista">{sue.map((v) => <Riga key={v.id} v={v} insieme={insieme.has(v.id)} azioni={azioni} togliere />)}</ul>
          : !cerca ? <div className="vuoto riquadro-vuoto"><p>{stato === 'da_guardare' ? 'Non hai ancora scelto che cosa guardare.' : `Nessun titolo in "${nomeStato(stato)}".`}</p><a className="pulsante" href="#/catalogo">Scegli dal catalogo</a></div>
          : altrove.length ? <div className="vuoto riquadro-vuoto"><p>{`Niente in "${nomeStato(stato)}", ma c'è in un altro elenco:`}</p><div className="azioni">{altrove.map((s) => <button key={s.id} onClick={() => setStato(s.id)}>{s.nome} ({inStato(s.id).length})</button>)}</div></div>
          : <Nessuno filtri={scelti} filtra={filtra} senza={voci.filter((v) => passa(v, { ...LIBERI, q: scelti.q })).length} />}
      </section>
    </>
  )
}

function Riga({ v, insieme, azioni, togliere }: { v: Voce; insieme?: boolean; azioni: Azioni; togliere?: boolean }) {
  const { mia } = v
  const mancano = v.episodi ? v.episodi - mia.episodio : 0
  return (
    <li>
      <button className="apri" onClick={() => azioni.apri(v.id)}><Copertina t={v} l={48} a={68} /><span className="nome"><strong>{v.titolo}</strong><small>{infoAnime(v)}</small></span></button>
      <span className="etichette">{insieme && <i className="insieme-tag">Insieme</i>}{!v.disponibile ? <i>{insieme ? 'Non sul NAS' : 'Non più disponibile'}</i> : !v.web && <i>Non nel browser</i>}</span>
      <span className="voto">{mia.voto && <><Icona nome="stella" piena /><span className="nascosto">Voto </span>{mia.voto}</>}</span>
      <span className="progresso">
        {unico(v) ? <strong>{mia.stato === 'completato' ? 'Visto' : 'Da vedere'}</strong> : <><strong>Ep. {mia.episodio ? sigla(v, mia.episodio) : 0}</strong>{v.episodi && !v.stagioni ? ` / ${v.episodi}` : ''}</>}
        {mia.ripresa ? <small>Interrotto a {orologio(mia.ripresa.secondi)}</small> : !unico(v) && mancano > 0 && <small>{mancano === 1 ? '1 episodio da vedere' : `${mancano} da vedere`}</small>}
      </span>
      <span className="rapide">
        <Guarda t={v} mia={mia} disponibile={v.disponibile} prossimo={mia.prossimo} azioni={azioni} corto />
        {mia.stato !== 'completato' && <button className="piu" onClick={() => azioni.avanza(v)} aria-label={`Segna visto ${nomeSeguente(v, mia)} di ${v.titolo}`}>+1</button>}
        {togliere && <button className="togli" onClick={() => azioni.togli(v)} aria-label={`Togli ${v.titolo} dalla lista`} title="Togli dalla lista"><Icona nome="elimina" /></button>}
      </span>
    </li>
  )
}

// ---------- Insieme ----------

/** Prima quello che si sta guardando; in fondo pause e abbandoni. */
const PRECEDENZA: Record<Stato, number> = { in_corso: 0, da_guardare: 1, completato: 2, in_pausa: 3, droppato: 4 }
const finita = (v: VoceInsieme) => v.mia.stato === 'completato' && (v.insieme.stato === 'completato' || v.insieme.stato === 'droppato')
const inOrdine = (voci: VoceInsieme[]) => voci.filter((v) => !finita(v)).sort((a, b) => PRECEDENZA[a.insieme.stato] - PRECEDENZA[b.insieme.stato])
const daVedere = (voci: VoceInsieme[]) => inOrdine(voci).filter((v) => v.insieme.stato === 'in_corso' || v.insieme.stato === 'da_guardare')

const aChePunto = (t: Titolo, stato: Stato, episodio: number) =>
  unico(t) ? (stato === 'completato' ? 'Visto' : 'Da vedere') : stato === 'completato' ? 'Finita' : episodio ? `Episodio ${sigla(t, episodio)}` : 'Da iniziare'

/** A che punto siete, e gli episodi segnati da soli con il modo per toglierli. */
/** `soloLoro`: il proprio punto si legge già lì accanto. */
export function Punti({ v, azioni, soloLoro }: { v: VoceInsieme; azioni: Azioni; soloLoro?: boolean }) {
  const { insieme, mia } = v
  const avanti = !unico(v) && !insieme.rewatch ? mia.episodio - insieme.episodio : 0
  const s = insieme.segnato
  return (
    <>
      <dl className="punti">
        <dt>{insieme.rewatch ? 'Rewatch' : 'Insieme'}</dt><dd>{aChePunto(v, insieme.stato, insieme.episodio)}</dd>
        {!soloLoro && <><dt>Tu</dt><dd>{aChePunto(v, mia.stato, mia.episodio)}{avanti > 0 && <small> ({avanti} avanti)</small>}</dd></>}
      </dl>
      {s && <div className="segnato">
        <span>{unico(v) ? 'Segnato visto' : s.da < s.a ? `Episodi ${sigla(v, s.da)}-${sigla(v, s.a)} segnati` : `Episodio ${sigla(v, s.a)} segnato`} dall'ultima visione insieme.</span>
        <button onClick={() => azioni.nonVisto(v)} aria-label={`Non l'ho visto: ${v.titolo}`}>Non l'ho visto</button>
      </div>}
    </>
  )
}
export const FUORI_NAS = 'Non è sul NAS: qui trovi solo a che punto siete.'

function CartaInsieme({ v, azioni }: { v: VoceInsieme; azioni: Azioni }) {
  const { stato } = v.insieme
  return (
    <li>
      <Copertina t={v} l={84} a={126} />
      <div className="corpo">
        <button className="apri" onClick={() => azioni.apri(v.id)}><strong>{v.titolo}</strong><small>{infoAnime(v)}</small></button>
        {(stato === 'in_pausa' || stato === 'droppato') && <i className="insieme-tag ferma">{stato === 'in_pausa' ? 'In pausa' : 'Interrotta'}</i>}
        <Punti v={v} azioni={azioni} />
        {v.disponibile ? <Guarda t={v} mia={v.mia} disponibile prossimo={v.mia.prossimo} azioni={azioni} /> : <p className="tenue">{FUORI_NAS}</p>}
      </div>
    </li>
  )
}

function PaginaInsieme({ voci, anteprima, azioni }: { voci: VoceInsieme[]; anteprima: boolean; azioni: Azioni }) {
  const vive = inOrdine(voci), finite = voci.filter(finita)
  return (
    <>
      <Intro titolo="Insieme" testo="I titoli da vedere insieme a chi ti ha invitato. Quando li guardate, il tuo episodio si aggiorna da solo e non torna mai indietro." />
      {vive.length > 0 && <ul className="insieme" aria-label="Da vedere insieme">{vive.map((v) => <CartaInsieme key={v.id} v={v} azioni={azioni} />)}</ul>}
      {!vive.length && <div className="vuoto riquadro-vuoto"><p>{anteprima ? 'Qui ogni amico trova i titoli per cui lo hai scelto in "Con chi lo guardi".' : 'Nessun titolo da vedere insieme, per ora. Li sceglie chi ti ha invitato.'}</p></div>}
      {finite.length > 0 && <details><summary>Già finiti insieme ({finite.length})</summary><ul className="lista">{finite.map((v) => <Riga key={v.id} v={v} azioni={azioni} />)}</ul></details>}
    </>
  )
}

function Profilo({ nome, anteprima }: { nome: string; anteprima: boolean }) {
  const [esito, setEsito] = useState<{ ok: boolean; testo: string } | null>(null)
  const [occupato, setOccupato] = useState(false)
  const cambia = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const modulo = e.currentTarget, d = new FormData(modulo)
    setEsito(null)
    setOccupato(true)
    try {
      await chiama('PUT', '/ospite/password', { attuale: d.get('attuale'), nuova: d.get('nuova') })
      modulo.reset()
      setEsito({ ok: true, testo: 'Password cambiata. Gli altri dispositivi devono rientrare.' })
    } catch (x) {
      setEsito({ ok: false, testo: (x as Error).message })
    }
    setOccupato(false)
  }
  return (
    <>
      <Intro titolo={`Ciao ${nome}`} />
      <section className="riquadro">
        <h2>Che cosa vede chi ti ha invitato</h2>
        <p>Per i titoli <strong>Insieme</strong>: a che episodio sei e il tuo voto.</p>
        <p>Il resto della lista e le note non compaiono nella sua app. I dati però stanno sul suo NAS: non scriverci nulla di riservato.</p>
      </section>
      {!anteprima && <>
        <form className="riquadro modulo" onSubmit={cambia}>
          <h2>Cambia password</h2>
          <input type="text" name="utente" autoComplete="username" value={nome} readOnly hidden />
          <label>Password attuale<input type="password" name="attuale" autoComplete="current-password" required maxLength={200} /></label>
          <label>Nuova password (almeno 10 caratteri)<input type="password" name="nuova" autoComplete="new-password" required minLength={10} maxLength={200} /></label>
          {esito && <p className={esito.ok ? 'riuscito' : 'errore'} role={esito.ok ? 'status' : 'alert'}>{esito.testo}</p>}
          <div className="azioni"><button disabled={occupato}>Cambia password</button></div>
        </form>
        <div><button onClick={async () => { await chiama('POST', '/accesso/esci').catch(() => {}); location.assign('/') }}>Esci</button></div>
      </>}
    </>
  )
}
