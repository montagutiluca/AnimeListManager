import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { STATI, chiama, infoBreve, nomeLuogo, nomeStato, orologio, tempo, type Amico, type Automatico, type Spostato, type Stato, type Visione } from './api.ts'
import { Aggiungi, Amici, Scheda } from './Pannelli.tsx'
import { Archivio } from './Archivio.tsx'
import { Stagioni } from './Stagioni.tsx'
import { Impostazioni } from './Impostazioni.tsx'
import { AniList } from './AniList.tsx'
import { Confronta } from './Confronta.tsx'
import { Novita, Nuovo, daVedere, restano } from './Novita.tsx'
import { Statistiche } from './Statistiche.tsx'
import { Lettore, type Aperto } from './Lettore.tsx'
import { ChiediSchermo } from './ChiediSchermo.tsx'
import { leggiSchermo, scegliSchermo, useSchermo } from './schermo.ts'
import { Icona, Romaji } from './Icone.tsx'

const ORDINI = { recenti: 'Visti di recente', novita: 'Novità', meno: 'Meno episodi da vedere', piu: 'Più episodi da vedere', titolo: 'Titolo', voto: 'Voto', anno: 'Anno di uscita' }
type Ordine = keyof typeof ORDINI
const VISTE = { lista: 'Vista lista', griglia: 'Vista griglia', compatta: 'Vista griglia compatta' }
type Vista = keyof typeof VISTE
type Filtri = { stato: Stato | 'tutti'; q: string; con: string; genere: string; dove: string; ordine: Ordine; vista: Vista }
type Pannello = { tipo: 'scheda'; id: number } | { tipo: 'aggiungi' | 'amici' | 'confronta' | 'file' | 'stagioni' | 'impostazioni' | 'novita' | 'statistiche' | 'anilist' } | null
type Azione = { nome: string; fn: () => void }
/** `resta`: non sparisce da solo, aspetta una risposta. */
type Avviso = { testo: string; errore?: boolean; azione?: Azione; altra?: Azione; resta?: boolean }

/** Episodio aperto su un sito: al ritorno si chiede se è stato visto. Prima di qualche minuto sarebbe solo un disturbo. */
const APERTO = 'apertoSulWeb'
const DOPO = 5 * 60_000
const ENTRO = 24 * 3_600_000
const leggiAperto = () => { try { return JSON.parse(localStorage.getItem(APERTO) ?? 'null') as { visione: number; episodio: number; il: number } | null } catch { return null } }

/** Dopo un aggiornamento dell'app ricarica la pagina, ma non mentre si sta scrivendo in una finestra. */
function aggiornaPagina(nuova: string | null) {
  const mia = document.querySelector<HTMLScriptElement>('script[type=module][src*="/assets/index-"]')
  if (!nuova || !mia || mia.src.endsWith(nuova) || document.querySelector('dialog[open]') || sessionStorage.getItem('pagina') === nuova) return
  sessionStorage.setItem('pagina', nuova)
  location.reload()
}

const normalizza = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/* Filtri e pannello aperto stanno nell'indirizzo: ricaricando si ritrovano, e Indietro chiude il pannello. */
function leggiFiltri(): Filtri {
  const p = new URLSearchParams(location.search)
  const uno = <T extends string>(k: string, ammessi: readonly T[], altrimenti: T) => {
    const v = (p.get(k) ?? localStorage.getItem(k)) as T
    return ammessi.includes(v) ? v : altrimenti
  }
  return {
    stato: uno('stato', [...STATI.map((s) => s.id), 'tutti'] as const, 'in_corso'),
    ordine: uno('ordine', Object.keys(ORDINI) as Ordine[], 'recenti'),
    vista: uno('vista', Object.keys(VISTE) as Vista[], 'lista'),
    q: p.get('q') ?? '', con: p.get('con') ?? '', genere: p.get('genere') ?? '', dove: p.get('dove') ?? '',
  }
}
function leggiPannello(): Pannello {
  const v = new URLSearchParams(location.search).get('apri')
  if (v === 'aggiungi' || v === 'amici' || v === 'confronta' || v === 'file' || v === 'stagioni' || v === 'impostazioni' || v === 'novita' || v === 'statistiche' || v === 'anilist') return { tipo: v }
  return v && Number(v) ? { tipo: 'scheda', id: Number(v) } : null
}
function indirizzo(modifiche: Record<string, string | null>) {
  const p = new URLSearchParams(location.search)
  for (const [k, v] of Object.entries(modifiche)) v ? p.set(k, v) : p.delete(k)
  return `?${p}`
}

export function App() {
  const [visioni, setVisioni] = useState<Visione[] | null>(null)
  const [amici, setAmici] = useState<Amico[]>([])
  const [filtri, setFiltri] = useState(leggiFiltri)
  const [pannello, setPannello] = useState(leggiPannello)
  const [avviso, setAvviso] = useState<Avviso | null>(null)
  const [guasto, setGuasto] = useState('')
  // Conta solo sul telefono, dove i filtri stanno chiusi.
  const [filtriAperti, setFiltriAperti] = useState(false)
  const [lettore, setLettore] = useState<Aperto | null>(null)
  const [domanda, setDomanda] = useState<{ pc: string | null; v: Visione; file: number; episodio: number } | null>(null)
  const [automatico, setAutomatico] = useState<Automatico | null>(null)
  const [anilist, setAnilist] = useState<string | null>(null)
  const [spostato, setSpostato] = useState<Spostato | null>(null)
  const letta = useRef(0)
  // Valori fissati quando si cambia vista: dopo un +1 la riga resta sotto il puntatore.
  const [fermi, setFermi] = useState(new Map<number, { vista: number; restano: number; nuovo: number }>())
  const ricerca = useRef<HTMLInputElement>(null)
  const { stato, con, genere, dove, ordine, vista } = filtri
  const q = useDeferredValue(filtri.q)

  const carica = useCallback(async () => {
    letta.current = Date.now()
    try {
      const d = await chiama<{ visioni: Visione[]; amici: Amico[]; automatico: Automatico | null; spostato: Spostato | null; anilist: string | null; pagina: string | null }>('GET', '/lista')
      aggiornaPagina(d.pagina)
      setAutomatico(d.automatico)
      setSpostato(d.spostato)
      setAnilist(d.anilist)
      setVisioni(d.visioni)
      setAmici(d.amici)
      setGuasto('')
    } catch (e) { setGuasto((e as Error).message) }
  }, [])

  useEffect(() => { void carica() }, [carica])
  const caricata = visioni !== null
  // L'app può restare aperta per giorni: le novità arrivano senza ricaricare la pagina.
  useEffect(() => {
    // Tornando da VLC la pagina riprende solo il fuoco, senza essere stata nascosta.
    const rileggi = () => { if (!document.hidden && Date.now() - letta.current > 1000) void carica() }
    const t = setInterval(rileggi, 5 * 60_000)
    document.addEventListener('visibilitychange', rileggi)
    // La posizione finale arriva qualche secondo dopo la chiusura di VLC.
    let poi: ReturnType<typeof setTimeout> | undefined
    const tornato = () => { rileggi(); clearTimeout(poi); poi = setTimeout(rileggi, 15_000) }
    addEventListener('focus', tornato)
    return () => { clearInterval(t); clearTimeout(poi); removeEventListener('focus', tornato); document.removeEventListener('visibilitychange', rileggi) }
  }, [carica])
  useEffect(() => { setFermi(new Map(visioni?.map((v) => [v.id, { vista: v.vista_il ?? 0, restano: restano(v), nuovo: v.nuovo?.uscito_il ?? 0 }]))) }, [stato, ordine, caricata])
  useEffect(() => {
    if (!avviso || avviso.errore || avviso.resta) return
    const t = setTimeout(() => setAvviso(null), avviso.azione ? 8000 : 4000)
    return () => clearTimeout(t)
  }, [avviso])
  useEffect(() => {
    // Il tasto Indietro del telefono chiude prima il video, poi la scheda.
    const indietro = () => { setPannello(leggiPannello()); if (!history.state?.lettore) setLettore(null) }
    const tasti = (e: KeyboardEvent) => {
      const scrive = (e.target as HTMLElement).closest('input, textarea, select, dialog')
      if (e.key === '/' && !scrive && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        ricerca.current?.focus()
      }
    }
    addEventListener('popstate', indietro)
    addEventListener('keydown', tasti)
    return () => { removeEventListener('popstate', indietro); removeEventListener('keydown', tasti) }
  }, [])

  const filtra = (m: Partial<Filtri>) => {
    setFiltri({ ...filtri, ...m })
    history.replaceState(history.state, '', indirizzo(m))
    for (const k of ['stato', 'ordine', 'vista'] as const) if (m[k]) localStorage.setItem(k, m[k])
    if (m.stato) scrollTo({ top: 0 })
  }
  const apri = (p: NonNullable<Pannello>) => {
    const url = indirizzo({ apri: p.tipo === 'scheda' ? String(p.id) : p.tipo })
    if (pannello) history.replaceState(history.state, '', url)
    else history.pushState({ pannello: true }, '', url)
    setAvviso(null)
    setPannello(p)
  }
  const apriScheda = (id: number) => apri({ tipo: 'scheda', id })
  const chiudi = useCallback(() => {
    if (!leggiPannello()) return
    if (history.state?.pannello) return history.back()
    history.replaceState(null, '', indirizzo({ apri: null }))
    setPannello(null)
  }, [])

  const filtrate = useMemo(() => {
    const cercato = normalizza(q.trim())
    return (visioni ?? []).filter((v) =>
      (!cercato || [v.anime.titolo, v.anime.originale, v.anime.romaji, v.anime.inglese].some((t) => t && normalizza(t).includes(cercato))) &&
      (!con || (con === 'solo' ? !v.amici.length : v.amici.includes(Number(con)))) &&
      (!genere || v.anime.generi.includes(genere)) &&
      (!dove || (dove === 'nessuno' ? !v.luoghi.length : dove === 'web' ? v.link.length > 0 : v.luoghi.some((l) => l === dove))))
  }, [visioni, q, con, genere, dove])

  const mostrate = useMemo(() => {
    const perTitolo = (a: Visione, b: Visione) => a.anime.titolo.localeCompare(b.anime.titolo, 'it', { numeric: true })
    const confronto: Record<Ordine, (a: Visione, b: Visione) => number> = {
      recenti: (a, b) => (fermi.get(b.id)?.vista ?? 0) - (fermi.get(a.id)?.vista ?? 0),
      novita: (a, b) => (fermi.get(b.id)?.nuovo ?? 0) - (fermi.get(a.id)?.nuovo ?? 0),
      // Chi è in pari va in fondo.
      meno: (a, b) => (fermi.get(a.id)?.restano || 1e9) - (fermi.get(b.id)?.restano || 1e9),
      piu: (a, b) => (fermi.get(b.id)?.restano ?? 0) - (fermi.get(a.id)?.restano ?? 0),
      titolo: () => 0,
      voto: (a, b) => (b.voto ?? 0) - (a.voto ?? 0),
      anno: (a, b) => (b.anime.anno ?? 0) - (a.anime.anno ?? 0),
    }
    return filtrate.filter((v) => stato === 'tutti' || v.stato === stato).sort((a, b) => confronto[ordine](a, b) || perTitolo(a, b))
  }, [filtrate, stato, ordine, fermi])

  const generi = useMemo(() => [...new Set((visioni ?? []).flatMap((v) => v.anime.generi))].sort(), [visioni])
  const nomi = useMemo(() => new Map(amici.map((a) => [a.id, a.nome])), [amici])
  const aperta = pannello?.tipo === 'scheda' ? visioni?.find((v) => v.id === pannello.id) : undefined

  const prova = async (fn: () => Promise<void>) => {
    try { await fn() } catch (e) { setAvviso({ testo: (e as Error).message, errore: true }) }
  }
  const avanza = (v: Visione) => prova(async () => {
    await chiama('POST', `/visioni/${v.id}/avanza`, { delta: 1 })
    const ultimo = v.anime.episodi !== null && v.episodio + 1 >= v.anime.episodi
    setAvviso({
      testo: ultimo ? `${v.anime.titolo}: completato` : `${v.anime.titolo}: visto l'episodio ${v.episodio + 1}`,
      azione: { nome: 'Annulla', fn: () => rimetti(v, v) },
    })
    await carica()
  })
  const rimetti = (v: Visione, { stato, episodio, iniziata_il, finita_il, vista_il }: Automatico['prima']) => prova(async () => {
    await chiama('PUT', `/visioni/${v.id}/posizione`, { stato, episodio, iniziata_il, finita_il, vista_il })
    setAvviso({ testo: `${v.anime.titolo}: avanzamento annullato` })
    await carica()
  })
  const sulWeb = (v: Visione, episodio: number) => {
    if (v.stato !== 'completato' && episodio === v.episodio + 1) localStorage.setItem(APERTO, JSON.stringify({ visione: v.id, episodio, il: Date.now() }))
  }
  // A ogni rilettura: prima ciò che è stato segnato da solo, poi la domanda sull'episodio aperto da un sito.
  useEffect(() => {
    if (!visioni || document.hidden) return
    if (automatico && localStorage.getItem('automatico') !== String(automatico.il)) {
      localStorage.setItem('automatico', String(automatico.il))
      const v = visioni.find((x) => x.id === automatico.visione)
      // Se nel frattempo l'avanzamento è cambiato, annullare rimetterebbe una posizione vecchia.
      if (v?.episodio === automatico.episodio) {
        setAvviso({
          testo: `${v.anime.titolo}: ${v.stato === 'completato' ? 'completato' : `visto l'episodio ${v.episodio}`}`, resta: true,
          azione: { nome: 'Annulla', fn: () => rimetti(v, automatico.prima) }, altra: { nome: 'Chiudi', fn: () => setAvviso(null) },
        })
        return
      }
    }
    if (spostato && Number(localStorage.getItem('spostato') ?? 0) < spostato.il) {
      localStorage.setItem('spostato', String(spostato.il))
      setAvviso({
        testo: `${spostato.titolo}: episodio ${spostato.episodio} spostato sul NAS`, resta: true,
        azione: { nome: 'Annulla', fn: () => prova(async () => {
          await chiama('POST', `/spostamenti/${spostato.id}/annulla`)
          setAvviso({ testo: `${spostato.titolo}: riporto l'episodio ${spostato.episodio} sul PC` })
          await carica()
        }) },
        altra: { nome: 'Chiudi', fn: () => setAvviso(null) },
      })
      return
    }
    const a = leggiAperto()
    if (!a) return
    const v = visioni.find((x) => x.id === a.visione)
    if (!v || v.stato === 'completato' || a.episodio !== v.episodio + 1 || Date.now() - a.il > ENTRO) return localStorage.removeItem(APERTO)
    if (Date.now() - a.il < DOPO) return
    setAvviso({
      testo: `Hai visto l'episodio ${a.episodio} di ${v.anime.titolo}?`, resta: true,
      azione: { nome: 'Sì', fn: () => { localStorage.removeItem(APERTO); void avanza(v) } },
      altra: { nome: 'No', fn: () => { localStorage.removeItem(APERTO); setAvviso(null) } },
    })
  }, [visioni, automatico, spostato])
  const apriLettore = (v: Visione, file: number, episodio: number) => {
    const prossimo = episodio === v.episodio + 1 && v.stato !== 'completato'
    if (!history.state?.lettore) history.pushState({ ...history.state, lettore: true }, '', location.search || '?')
    setAvviso(null)
    // Si riprende qualche secondo prima, come in VLC.
    setLettore({ visione: v.id, file, episodio, inizio: prossimo && v.ripresa ? Math.max(0, v.ripresa.secondi - 5) : 0 })
  }
  const chiudiLettore = useCallback(() => {
    if (history.state?.lettore) history.back()
    else setLettore(null)
    void carica()
  }, [carica])
  const guarda = (v: Visione, file: number, episodio: number, qui = false) => prova(async () => {
    const nas = episodio === v.episodio + 1 ? v.prossimo?.nas : null
    if (qui || leggiSchermo() === 'qui') return apriLettore(v, nas ?? file, episodio)
    const pc = await chiama<{ serve: boolean; nome: string | null; collegato: boolean }>('GET', '/aiutante')
    // Senza aiutante l'app gira su questo stesso PC: VLC si apre qui e non c'è nulla da scegliere.
    if (pc.serve && !leggiSchermo()) return setDomanda({ pc: pc.nome, v, file, episodio })
    if (pc.serve && !pc.collegato && nas) return setAvviso({
      testo: `${pc.nome ?? 'Il PC di casa'} è spento, oppure l'aiutante è chiuso`, errore: true,
      azione: { nome: 'Guarda nel browser', fn: () => apriLettore(v, nas, episodio) },
    })
    setAvviso({ testo: `Apro l'episodio ${episodio} di ${v.anime.titolo}…` })
    const prossimo = episodio === v.episodio + 1 && v.stato !== 'completato'
    const { seguito } = await chiama<{ seguito: boolean }>('POST', `/file/${file}/apri`, { come: 'video', ...(prossimo && { visione: v.id, episodio }) })
    setAvviso({
      testo: `${v.anime.titolo}: episodio ${episodio} aperto in VLC${seguito ? '. Si segna visto da solo verso la fine' : ''}`,
      azione: !seguito && episodio === v.episodio + 1 ? { nome: 'Segna visto', fn: () => avanza(v) } : undefined,
    })
  })

  const nuovi = visioni?.filter((v) => v.nuovo).length ?? 0
  const attivi = Boolean(filtri.q || con || genere || dove)
  const scelti = [con, genere, dove].filter(Boolean).length
  const azzera = () => filtra({ q: '', con: '', genere: '', dove: '' })

  // Con una finestra aperta la pagina sotto non si può toccare: in Novità e nella scheda il messaggio, con Annulla, sta dentro la finestra.
  const inVisione = lettore ? visioni?.find((v) => v.id === lettore.visione) : undefined
  const messaggio = (
    <div className={`avviso ${avviso?.errore ? 'errore' : ''}`} role="status">
      {avviso && <>
        <span>{avviso.testo}</span>
        {avviso.azione && <button onClick={avviso.azione.fn}>{avviso.azione.nome}</button>}
        {avviso.altra && <button onClick={avviso.altra.fn}>{avviso.altra.nome}</button>}
        {avviso.errore && <button onClick={() => setAvviso(null)}>Chiudi</button>}
      </>}
    </div>
  )

  return (
    <>
      <a className="salta" href="#elenco">Vai alla lista</a>
      <header>
        <h1><img src="/marchio.svg" alt="Anime List Manager" width="212" height="56" /></h1>
        <nav aria-label="Azioni">
          <Tema />
          <button className="tema" title="Impostazioni" aria-label="Impostazioni" onClick={() => apri({ tipo: 'impostazioni' })}><Icona nome="impostazioni" /></button>
          <button aria-label={nuovi ? `Novità: ${nuovi === 1 ? '1 nuovo episodio' : `${nuovi} nuovi episodi`}` : 'Novità'} onClick={() => apri({ tipo: 'novita' })}>
            <Icona nome="campana" />Novità{nuovi > 0 && <span className="conta">{nuovi}</span>}
          </button>
          <button onClick={() => apri({ tipo: 'amici' })}><Icona nome="amici" />Amici</button>
          <button onClick={() => apri({ tipo: 'file' })}><Icona nome="cartella" />File</button>
          <button onClick={() => apri({ tipo: 'stagioni' })}><Icona nome="stagioni" />Stagioni</button>
          <button onClick={() => apri({ tipo: 'statistiche' })}><Icona nome="grafico" />Statistiche</button>
          <button onClick={() => apri({ tipo: 'confronta' })}><Icona nome="confronta" />Confronta</button>
          <button className="primario" onClick={() => apri({ tipo: 'aggiungi' })}><Icona nome="piu" />Aggiungi anime</button>
        </nav>
      </header>

      {anilist && <p className="fascia" role="status"><span>{anilist}.</span><button onClick={() => apri({ tipo: 'anilist' })}>Apri AniList</button></p>}
      <div className="barra">
        <div className="stati" role="group" aria-label="Stato">
          {[...STATI, { id: 'tutti' as const, nome: 'Tutti' }].map((s) => (
            <button key={s.id} aria-pressed={stato === s.id} onClick={() => filtra({ stato: s.id })}>
              {s.nome} <span>{s.id === 'tutti' ? filtrate.length : filtrate.filter((v) => v.stato === s.id).length}</span>
            </button>
          ))}
        </div>
        <div className={filtriAperti ? 'filtri aperti' : 'filtri'}>
          <label className="ricerca">
            <span className="nascosto">Cerca nella tua lista</span>
            <Icona nome="cerca" />
            <input ref={ricerca} type="search" placeholder="Cerca nella tua lista" value={filtri.q} onChange={(e) => filtra({ q: e.target.value })} />
            <kbd aria-hidden="true">/</kbd>
          </label>
          <button className="mostra-filtri" aria-expanded={filtriAperti} onClick={() => setFiltriAperti(!filtriAperti)}>
            <Icona nome="impostazioni" />Filtri e ordine{scelti > 0 && <span className="conta" aria-label={scelti === 1 ? '1 filtro attivo' : `${scelti} filtri attivi`}>{scelti}</span>}
          </button>
          <label><span>Con chi</span>
            <select data-attivo={Boolean(con)} value={con} onChange={(e) => filtra({ con: e.target.value })}>
              <option value="">Tutti</option>
              <option value="solo">Da solo</option>
              {amici.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
            </select>
          </label>
          <label><span>Genere</span>
            <select data-attivo={Boolean(genere)} value={genere} onChange={(e) => filtra({ genere: e.target.value })}>
              <option value="">Tutti</option>
              {generi.map((g) => <option key={g}>{g}</option>)}
            </select>
          </label>
          <label><span>Dove</span>
            <select data-attivo={Boolean(dove)} value={dove} onChange={(e) => filtra({ dove: e.target.value })}>
              <option value="">Ovunque</option>
              <option value="locale">In locale</option>
              <option value="archivio">Sul NAS</option>
              <option value="web">Con link web</option>
              <option value="nessuno">Senza file</option>
            </select>
          </label>
          <label><span>Ordina per</span>
            <select value={ordine} onChange={(e) => filtra({ ordine: e.target.value as Ordine })}>
              {Object.entries(ORDINI).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </select>
          </label>
          <div className="viste" role="group" aria-label="Vista">
            {(Object.keys(VISTE) as Vista[]).map((x) => (
              <button key={x} aria-pressed={vista === x} aria-label={VISTE[x]} title={VISTE[x]} onClick={() => filtra({ vista: x })}><Icona nome={x} /></button>
            ))}
          </div>
        </div>
        {attivi && caricata && (
          <p className="esito">
            <span role="status">{mostrate.length === 1 ? '1 anime trovato' : `${mostrate.length} anime trovati`}</span>
            <button className="collegamento" onClick={azzera}>Azzera i filtri</button>
          </p>
        )}
      </div>

      <main id="elenco" tabIndex={-1}>
        {guasto && (
          <div className="guasto" role="alert">
            <p>{guasto}</p>
            <button onClick={carica}>Riprova</button>
          </div>
        )}
        {visioni === null ? !guasto && (
          <div className="lista" role="status" aria-label="Caricamento della lista">
            {Array.from({ length: 8 }, (_, i) => <div key={i} className="attesa"><i /><span><b /><b /></span></div>)}
          </div>
        ) : visioni.length === 0 ? (
          <div className="vuoto">
            <img src="/zibellino.svg" alt="" />
            <p>La lista è vuota. Carica il file XML di AnimeWorld o aggiungi un anime.</p>
            <button className="primario" onClick={() => apri({ tipo: 'confronta' })}>Carica la lista</button>
          </div>
        ) : mostrate.length === 0 ? (
          <div className="vuoto">
            <p>{attivi ? 'Nessun anime corrisponde ai filtri in questo stato.' : 'Nessun anime in questo stato.'}</p>
            {attivi && filtrate.length > 0 && stato !== 'tutti' && (
              <button onClick={() => filtra({ stato: 'tutti' })}>Cerca in tutti gli stati ({filtrate.length})</button>
            )}
            {attivi && <button onClick={azzera}>Azzera i filtri</button>}
          </div>
        ) : (
          <ul className={vista}>
            {mostrate.map((v) => vista === 'compatta' ? (
              <li key={v.id} className={v.nuovo ? 'ha-nuovo' : undefined}>
                <Copertina v={v} conConto={ordine === 'meno' || ordine === 'piu'} conStato={stato === 'tutti'} nomi={nomi} apri={() => apriScheda(v.id)} />
                {v.stato !== 'completato' && <PiuUno v={v} avanza={avanza} />}
              </li>
            ) : (
              <li key={v.id} className={[v.nuovo && 'ha-nuovo', !v.anime.episodi && 'lungo'].filter(Boolean).join(' ') || undefined}>
                <button className="apri" onClick={() => apriScheda(v.id)}>
                  <span className="foto">
                    <img src={v.anime.copertina ?? undefined} alt="" loading="lazy" width="48" height="68" />
                    {vista === 'griglia' && <Nuovo v={v} corto />}
                  </span>
                  <span className="nome">
                    <strong>{v.anime.titolo}</strong>
                    <Romaji testo={v.anime.romaji} titolo={v.anime.titolo} />
                    {v.nuovo ? <span className="sotto">{vista === 'lista' && <Nuovo v={v} />}<small>{vista === 'griglia' && 'Uscito '}{tempo(v.nuovo.uscito_il)}</small></span> : <small>{sottotitolo(v)}</small>}
                  </span>
                </button>
                <span className="etichette">
                  {v.rewatch ? <i><Icona nome="ripeti" />Rewatch</i> : null}
                  {v.lingua === 'ita' && <i>ITA</i>}
                  {v.luoghi.map((l) => <i key={l}>{nomeLuogo[l]}</i>)}
                  {v.amici.map((a) => <i key={a} className="amico">{nomi.get(a)}</i>)}
                </span>
                <span className="voto">{v.voto && <><Icona nome="stella" piena /><span className="nascosto">Voto</span> {v.voto}</>}</span>
                {stato === 'tutti' && <span className={`stato ${v.stato}`}>{nomeStato(v.stato)}</span>}
                <Progresso v={v} />
                <span className="rapide">
                  <Guarda v={v} guarda={guarda} sulWeb={sulWeb} />
                  {v.stato !== 'completato' && <PiuUno v={v} avanza={avanza} />}
                </span>
              </li>
            ))}
          </ul>
        )}
      </main>

      {aperta && <Scheda key={aperta.id} v={aperta} visioni={visioni!} amici={amici} chiudi={chiudi} carica={carica} apri={apriScheda} guarda={guarda} sulWeb={sulWeb} messaggio={!inVisione && messaggio} impostazioni={() => apri({ tipo: 'impostazioni' })} />}
      {pannello?.tipo === 'novita' && <Novita visioni={visioni ?? []} chiudi={chiudi} carica={carica} apri={apriScheda} avanza={avanza} sulWeb={sulWeb} messaggio={!inVisione && messaggio} />}
      {pannello?.tipo === 'statistiche' && <Statistiche chiudi={chiudi} carica={carica} apri={apriScheda} messaggio={!inVisione && messaggio}
        avvisa={(testo, annulla) => setAvviso({ testo, azione: { nome: 'Annulla', fn: () => void prova(async () => { await annulla(); setAvviso(null) }) } })} />}
      {pannello?.tipo === 'impostazioni' && <Impostazioni chiudi={chiudi} carica={carica} anilist={() => apri({ tipo: 'anilist' })} />}
      {pannello?.tipo === 'anilist' && <AniList chiudi={chiudi} carica={carica} apri={(animeId) => {
        const v = visioni?.find((x) => x.anime_id === animeId)
        if (v) apriScheda(v.id)
      }} />}
      {pannello?.tipo === 'stagioni' && <Stagioni chiudi={chiudi} carica={carica} apri={(animeId) => {
        const v = visioni?.find((x) => x.anime_id === animeId)
        if (v) apriScheda(v.id)
      }} />}
      {pannello?.tipo === 'file' && <Archivio visioni={visioni ?? []} chiudi={chiudi} carica={carica} />}
      {pannello?.tipo === 'aggiungi' && <Aggiungi visioni={visioni ?? []} chiudi={chiudi} carica={carica} apri={apriScheda} />}
      {pannello?.tipo === 'amici' && <Amici amici={amici} visioni={visioni ?? []} chiudi={chiudi} carica={carica} />}
      {pannello?.tipo === 'confronta' && <Confronta chiudi={chiudi} carica={carica} apri={apriScheda} />}
      {pannello?.tipo !== 'novita' && pannello?.tipo !== 'statistiche' && !aperta && !inVisione && messaggio}
      {domanda && <ChiediSchermo pc={domanda.pc} chiudi={() => setDomanda(null)} scegli={(s) => {
        scegliSchermo(s)
        setDomanda(null)
        void guarda(domanda.v, domanda.file, domanda.episodio)
      }} />}
      {lettore && inVisione && <Lettore v={inVisione} aperto={lettore} chiudi={chiudiLettore} visto={() => void carica()} passaAVlc={() => sulWeb(inVisione, lettore.episodio)}
        avanti={inVisione.episodio === lettore.episodio && inVisione.prossimo?.nas ? () => apriLettore(inVisione, inVisione.prossimo!.nas!, lettore.episodio + 1) : null} messaggio={messaggio} />}
    </>
  )
}

const TEMI = ['automatico', 'chiaro', 'scuro'] as const

function Tema() {
  const [tema, setTema] = useState(() => TEMI.find((t) => t === localStorage.getItem('tema')) ?? 'automatico')
  const prossimo = TEMI[(TEMI.indexOf(tema) + 1) % TEMI.length]
  const cambia = () => {
    document.documentElement.dataset.tema = prossimo
    localStorage.setItem('tema', prossimo)
    setTema(prossimo)
  }
  const testo = `Tema ${tema}. Passa a ${prossimo}`
  return <button className="tema" onClick={cambia} title={testo} aria-label={testo}><Icona nome={tema} /></button>
}

function sottotitolo({ anime, vista_il, episodio, ripresa }: Visione) {
  if (ripresa) return `Ep. ${episodio + 1} interrotto a ${orologio(ripresa.secondi)}`
  if (anime.prossimo_ep && anime.prossimo_il && anime.prossimo_il > Date.now()) return `Ep. ${anime.prossimo_ep} in uscita ${tempo(anime.prossimo_il)}`
  if (vista_il) return `Visto ${tempo(vista_il)}`
  return infoBreve(anime.formato, anime.anno, null)
}

/** Prossimo episodio, in VLC o nel browser; se non c'è il file, la pagina web salvata. */
function Guarda({ v, guarda, sulWeb }: { v: Visione; sulWeb: (v: Visione, episodio: number) => void; guarda: (v: Visione, file: number, episodio: number) => void }) {
  const ep = v.episodio + 1
  const qui = useSchermo() === 'qui'
  if (v.prossimo && (!qui || v.prossimo.nas)) {
    const verbo = v.ripresa ? 'Riprendi' : 'Guarda'
    const da = v.ripresa ? ` da ${orologio(v.ripresa.secondi)}` : ''
    const testo = `${verbo} l'episodio ${ep} di ${v.anime.titolo}${da}`
    return <button className="guarda" title={`${verbo} l'episodio ${ep}${da} (${nomeLuogo[qui ? 'archivio' : v.prossimo.luogo]})`} aria-label={testo} onClick={() => guarda(v, v.prossimo!.id, ep)}><Icona nome="play" piena /></button>
  }
  const [l] = v.link
  if (!l || v.stato === 'completato') return null
  return <a className="pulsante guarda" onClick={() => sulWeb(v, ep)} href={l.url} target="_blank" rel="noreferrer" title={`Apri su ${l.nome}`} aria-label={`Apri ${v.anime.titolo} su ${l.nome}`}><Icona nome="esterno" /></a>
}

function PiuUno({ v, avanza }: { v: Visione; avanza: (v: Visione) => void }) {
  return (
    <button className="piu" onClick={() => avanza(v)} title="Segna visto il prossimo episodio"
      aria-label={`Segna visto il prossimo episodio di ${v.anime.titolo}`}>+1</button>
  )
}

/** Vista compatta: i dati stanno sulla copertina, il resto si legge nel suggerimento e nella scheda. */
function Copertina({ v, conStato, conConto, nomi, apri }: { v: Visione; conStato: boolean; conConto: boolean; nomi: Map<number, string>; apri: () => void }) {
  const { titolo, copertina, episodi, usciti } = v.anime
  const mancanti = restano(v)
  const totale = episodi ?? usciti
  const con = v.amici.map((a) => nomi.get(a)).join(', ')
  const dettagli = [titolo, v.anime.romaji !== titolo && v.anime.romaji, sottotitolo(v), v.nuovo && `Nuovo episodio ${v.nuovo.episodio}`, mancanti > 0 && daVedere(mancanti), v.luoghi.length > 0 && v.luoghi.map((l) => nomeLuogo[l]).join(' e '), con && `Con ${con}`].filter(Boolean).join('\n')
  const letto = [titolo, v.nuovo && `nuovo episodio ${v.nuovo.episodio}`, nomeStato(v.stato), `episodio ${v.episodio}${episodi ? ` di ${episodi}` : ''}`, v.voto && `voto ${v.voto}`,
    v.rewatch && 'rewatch', v.lingua === 'ita' && 'doppiato in italiano', con && `con ${con}`].filter(Boolean).join(', ')
  return (
    <button className="apri" onClick={apri} title={dettagli} aria-label={letto}>
      <span className="copertina">
        <img src={copertina ?? undefined} alt="" loading="lazy" width="120" height="180" />
        <Nuovo v={v} corto />
        <span className="segni">
          {v.voto && <i><Icona nome="stella" piena />{v.voto}</i>}
          {v.rewatch ? <i><Icona nome="ripeti" /></i> : null}
          {v.lingua === 'ita' && <i>ITA</i>}
          {con && <i><Icona nome="amici" />{v.amici.length}</i>}
        </span>
        <i className="episodi">{v.episodio}/{episodi ?? '?'}</i>
        {v.stato !== 'completato' && v.episodio > 0 && totale ? (
          <span className="avanzamento">
            <i style={{ width: `${Math.min(100, ((usciti ?? totale) / totale) * 100)}%` }} />
            <b style={{ width: `${Math.min(100, (v.episodio / totale) * 100)}%` }} />
          </span>
        ) : null}
      </span>
      <strong>{titolo}</strong>
      {conConto && mancanti > 0 && <small>{daVedere(mancanti)}</small>}
      {conStato && <small className={`stato ${v.stato}`}>{nomeStato(v.stato)}</small>}
    </button>
  )
}

/** Episodio corrente sul totale; i trattini, al massimo cinque, danno a colpo d'occhio quanto manca. */
function Progresso({ v }: { v: Visione }) {
  const { episodi, usciti } = v.anime
  const mancanti = restano(v)
  return (
    <span className="progresso">
      <span><strong>Ep. {v.episodio}</strong> / {episodi ?? (usciti ? `${usciti} usciti` : '?')}</span>
      {(v.stato === 'in_corso' || v.stato === 'in_pausa') && (mancanti > 0
        ? <span className="quanti"><span className="trattini" aria-hidden="true">{Array.from({ length: Math.min(mancanti, 5) }, (_, i) => <i key={i} />)}</span>{daVedere(mancanti)}</span>
        : usciti !== null && <span className="quanti"><Icona nome="spunta" />In pari</span>)}
    </span>
  )
}
