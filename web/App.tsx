import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { LINGUE, STATI, chiama, TIPI, altro, infoAnime, nomeEpisodi, nomeLingua, normalizza, nomeLuogo, nomeStato, nomeTipo, orologio, sigla, sigleLingue, unico, tempo, type Amico, type Automatico, type DaGuardare, type DatiScheda, type Spostato, type Stato, type Tipo, type Visione, nomeProssimo, numeroProssimo, type Speciale } from './api.ts'
import { Aggiungi, Finestra, Scheda, type Apre } from './Pannelli.tsx'
import { Amici } from './Amici.tsx'
import { AbbinaAltri, AggiungiAltro, Selezione } from './Altri.tsx'
import { Archivio } from './Archivio.tsx'
import { Stagioni } from './Stagioni.tsx'
import { Impostazioni } from './Impostazioni.tsx'
import { AniList } from './AniList.tsx'
import { Confronta } from './Confronta.tsx'
import { Novita, Nuovo, daVedere, restano } from './Novita.tsx'
import { Statistiche } from './Statistiche.tsx'
import { Lettore, type Aperto } from './Lettore.tsx'
import { successivo } from './dopo.ts'
import { Tema } from './Tema.tsx'
import { ChiediSchermo } from './ChiediSchermo.tsx'
import { Barra, Etichette, Scelta } from './Ricerca.tsx'
import { percheNo, puoInVlc, daDove, perLettore, siSegna } from './guarda.ts'
import { perVlc, scaricaLista } from './vlc.ts'
import { TELEFONO, leggiSchermo, scegliSchermo, useSchermo } from './schermo.ts'
import { Icona, Romaji } from './Icone.tsx'

const ORDINI = { recenti: 'Visti di recente', novita: 'Novità', meno: 'Meno episodi da vedere', piu: 'Più episodi da vedere', titolo: 'Titolo', voto: 'Voto', anno: 'Anno di uscita' }
type Ordine = keyof typeof ORDINI
const DOVE = [['locale', 'In locale'], ['archivio', 'Sul NAS'], ['nessuno', 'Senza file'], ['mancano', 'Con episodi mancanti'], ['browser', 'Da convertire per il browser']] as const
const LINGUA = [...LINGUE.map((l) => [l.id, l.nome] as const), ['nessuna', 'Lingua non indicata'], ['trovata', 'Non indicata, ma nei file c\'è'], ['diversa', 'Diversa dai file']] as const
const VISTE = { lista: 'Vista lista', griglia: 'Vista griglia', compatta: 'Vista griglia compatta' }
type Vista = keyof typeof VISTE
type Sezione = 'anime' | 'altri'
type Filtri = { sezione: Sezione; tipo: Tipo | ''; cartella: string; stato: Stato | 'tutti'; q: string; con: string; genere: string; dove: string; lingua: string; ordine: Ordine; vista: Vista }
type Pannello = { tipo: 'scheda'; id: number } | { tipo: 'aggiungi' | 'amici' | 'confronta' | 'file' | 'stagioni' | 'impostazioni' | 'novita' | 'statistiche' | 'anilist' } | null
type Azione = { nome: string; fn: () => void }
/** `resta`: non sparisce da solo, aspetta una risposta. */
type Avviso = { testo: string; errore?: boolean; azione?: Azione; altra?: Azione; resta?: boolean }

/** Episodio aperto su un sito: al ritorno si chiede se è stato visto. Prima di qualche minuto sarebbe solo un disturbo. */
const APERTO = 'apertoSulWeb'
const DOPO = 5 * 60_000
const ENTRO = 24 * 3_600_000
const leggiAperto = () => { try { return JSON.parse(localStorage.getItem(APERTO) ?? 'null') as { visione: number; episodio: number; speciale?: { id: number; chiave: string; nome: string }; il: number } | null } catch { return null } }

/** Dopo un aggiornamento dell'app ricarica la pagina, ma non mentre si sta scrivendo in una finestra. */
function aggiornaPagina(nuova: string | null) {
  const mia = document.querySelector<HTMLScriptElement>('script[type=module][src*="/assets/index-"]')
  if (!nuova || !mia || mia.src.endsWith(nuova) || document.querySelector('dialog[open]') || sessionStorage.getItem('pagina') === nuova) return
  sessionStorage.setItem('pagina', nuova)
  location.reload()
}


/** Le due sezioni ricordano ciascuna il proprio stato e il proprio ordine. */
const chiave = (k: string, s: Sezione) => (s === 'altri' && k !== 'vista' ? `${k}-altri` : k)

/* Filtri e pannello aperto stanno nell'indirizzo: ricaricando si ritrovano, e Indietro chiude il pannello. */
function leggiFiltri(): Filtri {
  const p = new URLSearchParams(location.search)
  const sezione: Sezione = p.get('sezione') === 'altri' ? 'altri' : 'anime'
  const uno = <T extends string>(k: string, ammessi: readonly T[], altrimenti: T) => {
    const v = (p.get(k) ?? localStorage.getItem(chiave(k, sezione))) as T
    return ammessi.includes(v) ? v : altrimenti
  }
  const tipo = p.get('tipo')
  return {
    sezione, tipo: TIPI.find((t) => t.id === tipo)?.id ?? '', cartella: p.get('cartella') ?? '',
    stato: uno('stato', [...STATI.map((s) => s.id), 'tutti'] as const, sezione === 'altri' ? 'tutti' : 'in_corso'),
    ordine: uno('ordine', Object.keys(ORDINI) as Ordine[], sezione === 'altri' ? 'titolo' : 'recenti'),
    vista: uno('vista', Object.keys(VISTE) as Vista[], 'lista'),
    q: p.get('q') ?? '', con: p.get('con') ?? '', genere: p.get('genere') ?? '', dove: DOVE.find(([d]) => d === p.get('dove'))?.[0] ?? '', lingua: p.get('lingua') ?? '',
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
  /** Anime e altri video insieme. */
  const [tutte, setTutte] = useState<Visione[] | null>(null)
  /** Il server sa gestire gli altri video: falso finché non viene riavviato. */
  const [conAltri, setConAltri] = useState(false)
  const [scelte, setScelte] = useState<Set<number> | null>(null)
  const [amici, setAmici] = useState<Amico[]>([])
  const [filtri, setFiltri] = useState(leggiFiltri)
  const [pannello, setPannello] = useState(leggiPannello)
  const [avviso, setAvviso] = useState<Avviso | null>(null)
  const [guasto, setGuasto] = useState('')
  /** Sul telefono i comandi che non stanno nella testata. */
  const [menu, setMenu] = useState(false)
  const [lettore, setLettore] = useState<(Aperto & { speciale?: Speciale }) | null>(null)
  const [domanda, setDomanda] = useState<{ pc: string | null; v: Visione; file: DaGuardare; episodio: number } | null>(null)
  const [automatico, setAutomatico] = useState<Automatico | null>(null)
  const [anilist, setAnilist] = useState<string | null>(null)
  const [spostato, setSpostato] = useState<Spostato | null>(null)
  const letta = useRef(0)
  // Valori fissati quando si cambia vista: dopo un +1 la riga resta sotto il puntatore.
  const [fermi, setFermi] = useState(new Map<number, { vista: number; restano: number; nuovo: number }>())
  const ricerca = useRef<HTMLInputElement>(null)
  const { stato, con, genere, dove, lingua, ordine, vista, tipo, cartella } = filtri
  const inAltri = conAltri && filtri.sezione === 'altri'
  const visioni = useMemo(() => tutte?.filter((v) => altro(v.anime) === inAltri) ?? null, [tutte, inAltri])
  const q = useDeferredValue(filtri.q)

  const carica = useCallback(async () => {
    letta.current = Date.now()
    try {
      const d = await chiama<{ visioni: Visione[]; amici: Amico[]; automatico: Automatico | null; spostato: Spostato | null; anilist: string | null; pagina: string | null; altri?: boolean }>('GET', '/lista')
      aggiornaPagina(d.pagina)
      setAutomatico(d.automatico)
      setSpostato(d.spostato)
      setAnilist(d.anilist)
      setTutte(d.visioni)
      setConAltri(d.altri === true)
      setAmici(d.amici)
      setGuasto('')
    } catch (e) { setGuasto((e as Error).message) }
  }, [])

  useEffect(() => { void carica() }, [carica])
  const caricata = tutte !== null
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
  useEffect(() => { setFermi(new Map(visioni?.map((v) => [v.id, { vista: v.vista_il ?? 0, restano: restano(v), nuovo: v.nuovo?.uscito_il ?? 0 }]))) }, [stato, ordine, caricata, inAltri])
  useEffect(() => {
    if (!avviso || avviso.errore || avviso.resta) return
    const t = setTimeout(() => setAvviso(null), avviso.azione ? 8000 : 4000)
    return () => clearTimeout(t)
  }, [avviso])
  useEffect(() => {
    // Il tasto Indietro del telefono chiude prima il video, poi la scheda.
    const indietro = () => { setPannello(leggiPannello()); setFiltri(leggiFiltri()); setScelte(null); if (!history.state?.lettore) setLettore(null) }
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
    for (const k of ['stato', 'ordine', 'vista'] as const) if (m[k]) localStorage.setItem(chiave(k, filtri.sezione), m[k])
    if (m.stato) scrollTo({ top: 0 })
  }
  /** Cambiare sezione è come cambiare pagina: Indietro riporta alla precedente. */
  const vaiA = (sezione: Sezione) => {
    if (sezione === filtri.sezione) return
    history.pushState(null, '', sezione === 'altri' ? '?sezione=altri' : '?')
    setFiltri(leggiFiltri())
    setScelte(null)
    setAvviso(null)
    scrollTo({ top: 0 })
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
      (!lingua || (lingua === 'nessuna' ? !v.lingue.length : lingua === 'trovata' ? !v.lingue.length && Boolean(v.tracce) : lingua === 'diversa' ? v.lingue.length > 0 && Boolean(v.tracce) : v.lingue.some((l) => l === lingua))) &&
      (!cartella || (v.cartelle ?? []).includes(cartella)) &&
      (!dove || (dove === 'nessuno' ? !v.luoghi.length : dove === 'mancano' ? Boolean(v.mancano) : dove === 'browser' ? Boolean(v.problemi) : v.luoghi.some((l) => l === dove))))
  }, [visioni, q, con, genere, dove, lingua, cartella])
  const delTipo = useMemo(() => (tipo && inAltri ? filtrate.filter((v) => v.anime.tipo === tipo) : filtrate), [filtrate, tipo, inAltri])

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
    return delTipo.filter((v) => stato === 'tutti' || v.stato === stato).sort((a, b) => confronto[ordine](a, b) || perTitolo(a, b))
  }, [delTipo, stato, ordine, fermi])

  const generi = useMemo(() => [...new Set((visioni ?? []).flatMap((v) => v.anime.generi))].sort(), [visioni])
  const cartelle = useMemo(() => (inAltri ? [...new Set((visioni ?? []).flatMap((v) => v.cartelle ?? []))].sort((a, b) => a.localeCompare(b, 'it')) : []), [visioni, inAltri])
  const nomi = useMemo(() => new Map(amici.map((a) => [a.id, a.nome])), [amici])
  const aperta = pannello?.tipo === 'scheda' ? tutte?.find((v) => v.id === pannello.id) : undefined

  const prova = async (fn: () => Promise<void>) => {
    try { await fn() } catch (e) { setAvviso({ testo: (e as Error).message, errore: true }) }
  }
  /** `soloEpisodio`: proprio l'episodio, anche se prima viene uno speciale. */
  const avanza = (v: Visione, soloEpisodio = false) => prova(async () => {
    const { stato, speciale } = await chiama<{ stato?: Stato; speciale?: number | null }>('POST', `/visioni/${v.id}/avanza`, { delta: 1, ...(soloEpisodio && { episodio: true }) })
    const ultimo = stato ? stato === 'completato' : v.anime.episodi !== null && v.episodio + 1 >= v.anime.episodi
    setAvviso({
      testo: ultimo ? `${v.anime.titolo}: completato` : `${v.anime.titolo}: visto ${speciale ? nomeProssimo(v) : nomeEpisodi(v.anime, v.episodio + 1)}`,
      azione: { nome: 'Annulla', fn: () => rimetti(v, v, speciale) },
    })
    await carica()
  })
  const rimetti = (v: Visione, { stato, episodio, iniziata_il, finita_il, vista_il }: Automatico['prima'], speciale?: number | null) => prova(async () => {
    if (speciale) await chiama('POST', `/visioni/${v.id}/speciale`, { speciale, visto: false })
    await chiama('PUT', `/visioni/${v.id}/posizione`, { stato, episodio, iniziata_il, finita_il, vista_il })
    setAvviso({ testo: `${v.anime.titolo}: avanzamento annullato` })
    await carica()
  })
  const segnaSpeciale = (v: Visione, s: { id: number; nome: string }) => prova(async () => {
    await chiama('POST', `/visioni/${v.id}/speciale`, { speciale: s.id, visto: true })
    setAvviso({ testo: `${v.anime.titolo}: visto lo speciale ${s.nome}`, azione: { nome: 'Annulla', fn: () => rimetti(v, v, s.id) } })
    await carica()
  })
  /** Stato di molti titoli insieme, con Annulla. */
  const segnaInsieme = (nuovo: Stato) => prova(async () => {
    const ids = [...scelte ?? []]
    const { prima } = await chiama<{ prima: object[] }>('PATCH', '/visioni', { visioni: ids, stato: nuovo })
    setScelte(null)
    await carica()
    setAvviso({
      testo: `${ids.length === 1 ? '1 titolo segnato' : `${ids.length} titoli segnati`} come ${nomeStato(nuovo).toLowerCase()}`, resta: true,
      azione: { nome: 'Annulla', fn: () => void prova(async () => { await chiama('PUT', '/visioni/posizioni', { visioni: prima }); setAvviso({ testo: 'Tutto come prima' }); await carica() }) },
      altra: { nome: 'Chiudi', fn: () => setAvviso(null) },
    })
  })
  const tocca = (id: number) => setScelte((s) => { const x = new Set(s); if (!x.delete(id)) x.add(id); return x })
  const sulWeb = (v: Visione, episodio: number, speciale?: Speciale) => {
    if (speciale ? !v.speciali?.[speciale.chiave]?.visto : v.stato !== 'completato' && episodio === v.episodio + 1) localStorage.setItem(APERTO, JSON.stringify({ visione: v.id, episodio, speciale, il: Date.now() }))
  }
  // A ogni rilettura: prima ciò che è stato segnato da solo, poi la domanda sull'episodio aperto da un sito.
  useEffect(() => {
    if (!tutte || document.hidden) return
    if (automatico && localStorage.getItem('automatico') !== String(automatico.il)) {
      localStorage.setItem('automatico', String(automatico.il))
      const v = tutte.find((x) => x.id === automatico.visione)
      // Se nel frattempo l'avanzamento è cambiato, annullare rimetterebbe una posizione vecchia.
      if (v?.episodio === automatico.episodio) {
        setAvviso({
          testo: `${v.anime.titolo}: ${automatico.speciale ? `visto lo speciale ${automatico.speciale.nome}` : v.stato === 'completato' ? 'completato' : `visto ${nomeEpisodi(v.anime, v.episodio)}`}`, resta: true,
          azione: { nome: 'Annulla', fn: () => rimetti(v, automatico.prima, automatico.speciale?.id) }, altra: { nome: 'Chiudi', fn: () => setAvviso(null) },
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
    const v = tutte.find((x) => x.id === a.visione)
    if (!v || (a.speciale ? v.speciali?.[a.speciale.chiave]?.visto : v.stato === 'completato' || a.episodio !== v.episodio + 1) || Date.now() - a.il > ENTRO) return localStorage.removeItem(APERTO)
    if (Date.now() - a.il < DOPO) return
    setAvviso({
      testo: unico(v.anime) ? `Hai visto ${v.anime.titolo}?` : `Hai visto ${a.speciale ? `lo speciale ${a.speciale.nome}` : nomeEpisodi(v.anime, a.episodio)} di ${v.anime.titolo}?`, resta: true,
      azione: { nome: 'Sì', fn: () => { localStorage.removeItem(APERTO); void (a.speciale ? segnaSpeciale(v, a.speciale) : avanza(v, true)) } },
      altra: { nome: 'No', fn: () => { localStorage.removeItem(APERTO); setAvviso(null) } },
    })
  }, [tutte, automatico, spostato])
  const apriLettore = (v: Visione, file: DaGuardare, episodio: number, ultimo = episodio) => {
    const suo = v.saltato ? v.saltato.prossimo : v.prossimo
    const fino = !file.speciale && siSegna(v, file, episodio) ? suo?.fino ?? ultimo : ultimo
    if (!history.state?.lettore) history.pushState({ ...history.state, lettore: true }, '', location.search || '?')
    setAvviso(null)
    // Si riprende qualche secondo prima, come in VLC.
    setLettore({ visione: v.id, file: file.nas!, episodio, fino, inizio: daDove(v, file, episodio), speciale: file.speciale })
  }
  const chiudiLettore = useCallback(() => {
    if (history.state?.lettore) history.back()
    else setLettore(null)
    void carica()
  }, [carica])
  /** Nel browser, sempre. Se non basta lo si dice, e VLC resta a un tocco. */
  const guarda: Apre = (v, file, episodio) => {
    const perche = percheNo(v.anime, file, episodio)
    if (!perche) return apriLettore(v, file, episodio)
    const vlc = puoInVlc(file, leggiSchermo())
    setAvviso({ testo: vlc ? perche : `${perche} Spostalo sul NAS per vederlo da qui.`, resta: true,
      azione: vlc ? { nome: 'Apri in VLC', fn: () => inVlc(v, file, episodio) } : undefined, altra: { nome: 'Chiudi', fn: () => setAvviso(null) } })
  }
  const inVlc: Apre = (v, file, episodio) => void prova(async () => {
    const prossimo = siSegna(v, file, episodio)
    const titolo = file.speciale ? `${v.anime.titolo}: ${file.speciale.nome}` : unico(v.anime) ? v.anime.titolo : `${v.anime.titolo}: episodio ${sigla(v.anime, episodio)}`
    if (leggiSchermo() === 'qui') {
      const { url } = await chiama<{ url: string }>('POST', `/file/${file.nas}/collegamento`)
      const da = daDove(v, file, episodio)
      sulWeb(v, episodio, file.speciale)
      if (TELEFONO) return location.assign(perVlc(url, titolo, da))
      scaricaLista(url, titolo, da)
      return setAvviso({ testo: 'Apri il file che si è scaricato: il video parte in VLC' })
    }
    const pc = await chiama<{ serve: boolean; nome: string | null; collegato: boolean }>('GET', '/aiutante')
    // Senza aiutante l'app gira su questo stesso PC: VLC si apre qui e non c'è nulla da scegliere.
    if (pc.serve && !leggiSchermo()) return setDomanda({ pc: pc.nome, v, file, episodio })
    if (pc.serve && !pc.collegato) return setAvviso({
      testo: `${pc.nome ?? 'Il PC di casa'} è spento, oppure l'aiutante è chiuso`, errore: true,
      azione: percheNo(v.anime, file, episodio) ? undefined : { nome: 'Guarda nel browser', fn: () => guarda(v, file, episodio) },
    })
    setAvviso({ testo: unico(v.anime) ? `Apro ${v.anime.titolo}…` : `Apro ${file.speciale ? `lo speciale ${file.speciale.nome}` : nomeEpisodi(v.anime, episodio)} di ${v.anime.titolo}…` })
    const { seguito } = await chiama<{ seguito: boolean }>('POST', `/file/${file.id}/apri`, { come: 'video', ...(prossimo && { visione: v.id, ...(file.speciale ? { speciale: file.speciale.id } : { episodio }) }) })
    setAvviso({
      testo: `${titolo} aperto in VLC${seguito ? '. Si segna visto da solo verso la fine' : ''}`,
      azione: !seguito && prossimo ? { nome: 'Segna visto', fn: () => (file.speciale ? segnaSpeciale(v, file.speciale) : avanza(v, true)) } : undefined,
    })
  })

  const nuovi = tutte?.filter((v) => v.nuovo).length ?? 0
  const attivi = Boolean(filtri.q || con || genere || dove || lingua || cartella || (inAltri && tipo))
  const scelti = [
    con && { nome: con === 'solo' ? 'Da solo' : `Con ${nomi.get(Number(con)) ?? '?'}`, togli: () => filtra({ con: '' }) },
    genere && { nome: genere, togli: () => filtra({ genere: '' }) },
    cartella && { nome: cartella, togli: () => filtra({ cartella: '' }) },
    dove && { nome: DOVE.find(([d]) => d === dove)![1], togli: () => filtra({ dove: '' }) },
    lingua && { nome: LINGUA.find(([l]) => l === lingua)?.[1] ?? lingua, togli: () => filtra({ lingua: '' }) },
  ].filter((x) => x !== '')
  const senzaScelte = () => filtra({ con: '', genere: '', dove: '', lingua: '', cartella: '' })
  const azzera = () => filtra({ q: '', con: '', genere: '', dove: '', lingua: '', cartella: '', tipo: '' })
  const trovati = (n: number) => (inAltri ? n === 1 ? '1 titolo' : `${n} titoli` : `${n} anime`)

  // Con una finestra aperta la pagina sotto non si può toccare: in Novità e nella scheda il messaggio, con Annulla, sta dentro la finestra.
  const inVisione = lettore ? tutte?.find((v) => v.id === lettore.visione) : undefined
  // I file della serie aperta: servono a proporre l'episodio dopo, anche quando se ne riguarda uno.
  const [suoi, setSuoi] = useState<{ anime: number; pc: number[]; file: { episodio: number; fino: number; web: boolean; id: number }[] | 'ignoto'; speciali?: ReturnType<typeof perLettore>[] } | null>(null)
  const animeAperto = inVisione?.anime_id
  useEffect(() => {
    if (animeAperto === undefined) return
    let vale = true
    chiama<DatiScheda>('GET', `/anime/${animeAperto}`).then((d) => {
      if (vale) setSuoi({ anime: animeAperto, speciali: d.riepiloghi?.map(perLettore), pc: d.file.filter((f) => f.luogo === 'locale').map((f) => f.episodio),
        // Senza `sulNas` il server è ancora quello di prima: non sa quali file il browser apre.
        file: d.sulNas?.map(({ numero, fino, web, file }) => ({ episodio: numero, fino, web, id: file })) ?? d.file.filter((f) => f.luogo === 'archivio').map((f) => ({ id: f.id, episodio: f.episodio, fino: f.fino ?? f.episodio, web: true })) })
    }, () => { if (vale) setSuoi({ anime: animeAperto, pc: [], file: 'ignoto' }) })
    return () => { vale = false }
  }, [animeAperto, lettore?.file])
  const letti = suoi && suoi.anime === animeAperto ? suoi : null
  const segue = lettore && inVisione && !unico(inVisione.anime) && inVisione.anime.episodi !== 1 ? successivo(letti?.file ?? 'cerco', { ...lettore, speciale: lettore.speciale?.id }, { speciali: letti?.speciali, episodi: inVisione.anime.episodi, usciti: inVisione.anime.usciti, pc: letti?.pc }) : null
  const uscita = segue && inVisione?.anime.prossimo_ep === segue.episodio && (inVisione.anime.prossimo_il ?? 0) > Date.now() ? tempo(inVisione.anime.prossimo_il!) : undefined
  const lettoreFile: DaGuardare = { id: lettore?.file ?? 0, luogo: 'archivio', nas: lettore?.file ?? null, speciale: lettore?.speciale }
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
        <nav aria-label="Azioni" className="comandi-app">
          <Tema />
          <button className="tema nel-menu" title="Impostazioni" aria-label="Impostazioni" onClick={() => apri({ tipo: 'impostazioni' })}><Icona nome="impostazioni" /></button>
          {!inAltri && <button aria-label={nuovi ? `Novità: ${nuovi === 1 ? '1 nuovo episodio' : `${nuovi} nuovi episodi`}` : 'Novità'} onClick={() => apri({ tipo: 'novita' })}>
            <Icona nome="campana" /><span className="testo-pc">Novità</span>{nuovi > 0 && <span className="conta">{nuovi}</span>}
          </button>}
          <button className="nel-menu" onClick={() => apri({ tipo: 'amici' })}><Icona nome="amici" />Amici</button>
          <button className="nel-menu" onClick={() => apri({ tipo: 'file' })}><Icona nome="cartella" />{inAltri ? 'Abbina i file' : 'File'}</button>
          {!inAltri && <button className="nel-menu" onClick={() => apri({ tipo: 'stagioni' })}><Icona nome="stagioni" />Stagioni</button>}
          <button className="nel-menu" onClick={() => apri({ tipo: 'statistiche' })}><Icona nome="grafico" />Statistiche</button>
          <button className="primario" aria-label={inAltri ? 'Aggiungi film o serie' : 'Aggiungi anime'} onClick={() => apri({ tipo: 'aggiungi' })}><Icona nome="piu" /><span className="testo-pc">{inAltri ? 'Aggiungi film o serie' : 'Aggiungi anime'}</span></button>
          <button className="solo-tel" aria-label="Menu" aria-haspopup="dialog" onClick={() => setMenu(true)}><Icona nome="menu" /></button>
        </nav>
      </header>

      {conAltri && (
        <nav className="sezioni" aria-label="Sezioni">
          {([['anime', 'Anime'], ['altri', 'Altri video']] as const).map(([s, nome]) => (
            <a key={s} href={s === 'altri' ? '?sezione=altri' : '?'} aria-current={(s === 'altri') === inAltri ? 'page' : undefined}
              onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); vaiA(s) }}>{nome}</a>
          ))}
        </nav>
      )}
      {!inAltri && anilist && <p className="fascia" role="status"><span>{anilist}.</span><button onClick={() => apri({ tipo: 'anilist' })}>Apri AniList</button></p>}
      {inAltri && caricata && visioni!.length > 0 && (
        <div className="stati tipi" role="group" aria-label="Tipo">
          {[{ id: '' as const, nome: 'Tutti i tipi' }, ...TIPI].map((t) => {
            const n = t.id ? filtrate.filter((v) => v.anime.tipo === t.id).length : filtrate.length
            return (t.id === tipo || !t.id || visioni!.some((v) => v.anime.tipo === t.id)) && (
              <button key={t.id} aria-pressed={tipo === t.id} onClick={() => filtra({ tipo: t.id })}>{t.nome} <span>{n}</span></button>
            )
          })}
        </div>
      )}
      <div className="barra">
        <div className="stati" role="group" aria-label="Stato">
          {[...STATI, { id: 'tutti' as const, nome: 'Tutti' }].map((s) => (
            <button key={s.id} aria-pressed={stato === s.id} onClick={() => filtra({ stato: s.id })}>
              {s.nome} <span>{s.id === 'tutti' ? delTipo.length : delTipo.filter((v) => v.stato === s.id).length}</span>
            </button>
          ))}
        </div>
        <Barra testo="Cerca nella tua lista" q={filtri.q} cerca={(q) => filtra({ q })} campo={ricerca} attivi={scelti.length} togli={senzaScelte} mostra={`Mostra ${trovati(mostrate.length)}`}
          scelte={<>
            <Scelta nome="Con chi" tutti="Tutti" valore={con} voci={[['solo', 'Da solo'], ...amici.map((a) => [String(a.id), a.nome] as const)]} cambia={(x) => filtra({ con: x })} />
            <Scelta nome="Genere" tutti="Tutti" valore={genere} voci={generi.map((g) => [g, g] as const)} cambia={(x) => filtra({ genere: x })} />
            {cartelle.length > 1 && <Scelta nome="Cartella" tutti="Tutte" valore={cartella} voci={cartelle.map((c) => [c, c] as const)} cambia={(x) => filtra({ cartella: x })} />}
            <Scelta nome="Dove" tutti="Ovunque" valore={dove} voci={DOVE} cambia={(x) => filtra({ dove: x })} />
            <Scelta nome="Lingua" tutti="Tutte" valore={lingua} voci={LINGUA} cambia={(x) => filtra({ lingua: x })} />
            <Scelta nome="Ordina per" valore={ordine} voci={(Object.entries(ORDINI) as [Ordine, string][]).filter(([k]) => !inAltri || k !== 'novita')} cambia={(x) => { if (x) filtra({ ordine: x }) }} />
          </>} />
      </div>

      <main id="elenco" tabIndex={-1}>
        {caricata && visioni!.length > 0 && (
          <Etichette quanti={trovati(mostrate.length)} voci={scelti} azzera={senzaScelte}>
            <div className="viste" role="group" aria-label="Vista">
              {(Object.keys(VISTE) as Vista[]).map((x) => (
                <button key={x} aria-pressed={vista === x} aria-label={VISTE[x]} title={VISTE[x]} onClick={() => filtra({ vista: x })}><Icona nome={x} /></button>
              ))}
            </div>
            {inAltri && mostrate.length > 0 && !scelte && <button className="scegli-molti" title="Seleziona più titoli" aria-label="Seleziona più titoli" onClick={() => setScelte(new Set())}><Icona nome="seleziona" /><span className="testo-pc">Seleziona</span></button>}
          </Etichette>
        )}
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
        ) : visioni.length === 0 && inAltri ? (
          <div className="vuoto">
            <img src="/zibellino.svg" alt="" />
            <p>Qui vanno film, telefilm, cartoni, spettacoli e video personali. Abbina i file delle tue cartelle, oppure aggiungi un titolo.</p>
            <button className="primario" onClick={() => apri({ tipo: 'file' })}>Abbina i file</button>
          </div>
        ) : visioni.length === 0 ? (
          <div className="vuoto">
            <img src="/zibellino.svg" alt="" />
            <p>La lista è vuota. Carica il file XML di AnimeWorld o aggiungi un anime.</p>
            <button className="primario" onClick={() => apri({ tipo: 'confronta' })}>Carica la lista</button>
          </div>
        ) : mostrate.length === 0 ? (
          <div className="vuoto">
            <p>{`Nessun ${inAltri ? 'titolo' : 'anime'} ${attivi ? 'corrisponde ai filtri in questo stato.' : 'in questo stato.'}`}</p>
            {attivi && delTipo.length > 0 && stato !== 'tutti' && (
              <button onClick={() => filtra({ stato: 'tutti' })}>Cerca in tutti gli stati ({delTipo.length})</button>
            )}
            {attivi && <button onClick={azzera}>Azzera i filtri</button>}
          </div>
        ) : (
          <ul className={`${vista}${scelte ? ' si-sceglie' : ''}`}>
            {mostrate.map((v) => vista === 'compatta' ? (
              <li key={v.id} className={v.nuovo ? 'ha-nuovo' : undefined} data-scelto={scelte?.has(v.id) || undefined}>
                <Copertina v={v} conConto={ordine === 'meno' || ordine === 'piu'} conStato={stato === 'tutti'} nomi={nomi} scelto={scelte?.has(v.id)} apri={() => (scelte ? tocca(v.id) : apriScheda(v.id))} />
                {!scelte && v.stato !== 'completato' && <><Guarda v={v} guarda={guarda} /><PiuUno v={v} avanza={avanza} /></>}
              </li>
            ) : (
              <li key={v.id} className={[v.nuovo && 'ha-nuovo', !v.anime.episodi && 'lungo'].filter(Boolean).join(' ') || undefined} data-scelto={scelte?.has(v.id) || undefined}>
                <button className="apri" aria-pressed={scelte ? scelte.has(v.id) : undefined} onClick={() => (scelte ? tocca(v.id) : apriScheda(v.id))}>
                  <span className="foto">
                    {scelte && <Spunta si={scelte.has(v.id)} />}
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
                  {inAltri && !tipo && <i>{nomeTipo(v.anime.tipo)}</i>}
                  {v.rewatch ? <i><Icona nome="ripeti" />Rewatch</i> : null}
                  {sigleLingue(v.lingue) && <i title={v.lingue.map(nomeLingua).join(', ')}>{sigleLingue(v.lingue)}</i>}
                  {v.luoghi.map((l) => <i key={l}>{nomeLuogo[l]}{v.mancano?.luogo === l && <Mancano m={v.mancano} />}</i>)}
                  {v.problemi && (dove === 'browser' || v.problemi.chiusi + v.problemi.muti > 0) && <i className="converti" title={testoProblemi(v)}>{v.problemi.chiusi ? 'Non nel browser' : v.problemi.muti ? 'Muto nel browser' : 'Da verificare'}<span className="nascosto">: {testoProblemi(v)}</span></i>}
                  {v.amici.map((a) => <i key={a} className="amico">{nomi.get(a)}</i>)}
                </span>
                <span className="voto">{v.voto && <><Icona nome="stella" piena /><span className="nascosto">Voto</span> {v.voto}</>}</span>
                {stato === 'tutti' && <span className={`stato ${v.stato}`}>{nomeStato(v.stato)}</span>}
                <Progresso v={v} />
                {!scelte && <span className="rapide">
                  <Guarda v={v} guarda={guarda} />
                  {v.stato !== 'completato' && <PiuUno v={v} avanza={avanza} />}
                </span>}
              </li>
            ))}
          </ul>
        )}
      </main>

      {scelte && <Selezione scelti={mostrate.filter((v) => scelte.has(v.id)).length} mostrati={mostrate.length} esci={() => setScelte(null)} applica={segnaInsieme}
        seleziona={(si) => setScelte(new Set(si ? mostrate.map((v) => v.id) : []))} />}

      {aperta && <Scheda key={aperta.id} v={aperta} visioni={tutte!} amici={amici} chiudi={chiudi} carica={carica} apri={apriScheda} guarda={guarda} inVlc={inVlc} sulWeb={sulWeb} messaggio={!inVisione && messaggio} impostazioni={() => apri({ tipo: 'impostazioni' })} />}
      {pannello?.tipo === 'novita' && <Novita visioni={tutte ?? []} chiudi={chiudi} carica={carica} apri={apriScheda} avanza={(v) => avanza(v, true)} sulWeb={sulWeb} messaggio={!inVisione && messaggio} />}
      {pannello?.tipo === 'statistiche' && <Statistiche altri={inAltri} chiudi={chiudi} carica={carica} apri={apriScheda} messaggio={!inVisione && messaggio}
        avvisa={(testo, annulla) => setAvviso({ testo, azione: { nome: 'Annulla', fn: () => void prova(async () => { await annulla(); setAvviso(null) }) } })} />}
      {pannello?.tipo === 'impostazioni' && <Impostazioni chiudi={chiudi} carica={carica} confronta={() => apri({ tipo: 'confronta' })} anilist={() => apri({ tipo: 'anilist' })} />}
      {pannello?.tipo === 'anilist' && <AniList chiudi={chiudi} carica={carica} apri={(animeId) => {
        const v = tutte?.find((x) => x.anime_id === animeId)
        if (v) apriScheda(v.id)
      }} />}
      {pannello?.tipo === 'stagioni' && <Stagioni chiudi={chiudi} carica={carica} apri={(animeId) => {
        const v = tutte?.find((x) => x.anime_id === animeId)
        if (v) apriScheda(v.id)
      }} />}
      {pannello?.tipo === 'file' && caricata && inAltri && <AbbinaAltri visioni={tutte ?? []} chiudi={chiudi} carica={carica} impostazioni={() => apri({ tipo: 'impostazioni' })} avvisa={(testo) => setAvviso({ testo })} messaggio={messaggio} />}
      {pannello?.tipo === 'file' && caricata && !inAltri && <Archivio conAltri={conAltri} visioni={tutte ?? []} chiudi={chiudi} carica={carica} />}
      {pannello?.tipo === 'aggiungi' && caricata && inAltri && <AggiungiAltro chiudi={chiudi} carica={carica} apri={apriScheda} />}
      {pannello?.tipo === 'aggiungi' && caricata && !inAltri && <Aggiungi visioni={tutte ?? []} chiudi={chiudi} carica={carica} apri={apriScheda} />}
      {pannello?.tipo === 'amici' && <Amici amici={amici} visioni={tutte ?? []} chiudi={chiudi} carica={carica} />}
      {pannello?.tipo === 'confronta' && <Confronta chiudi={chiudi} carica={carica} apri={apriScheda} />}
      {pannello?.tipo !== 'novita' && pannello?.tipo !== 'statistiche' && !(pannello?.tipo === 'file' && inAltri) && !aperta && !inVisione && messaggio}
      {menu && (
        <Finestra titolo="Menu" chiudi={() => setMenu(false)}>
          <div className="voci-menu">
            {([['amici', 'amici', 'Amici'], ['file', 'cartella', inAltri ? 'Abbina i file' : 'File'], ...(inAltri ? [] : [['stagioni', 'stagioni', 'Stagioni']] as const), ['statistiche', 'grafico', 'Statistiche'], ['impostazioni', 'impostazioni', 'Impostazioni']] as const).map(([tipo, icona, nome]) => (
              <button key={tipo} onClick={() => { setMenu(false); apri({ tipo }) }}><Icona nome={icona} />{nome}</button>
            ))}
            <Tema voce />
          </div>
        </Finestra>
      )}
      {domanda && <ChiediSchermo pc={domanda.pc} chiudi={() => setDomanda(null)} scegli={(s) => {
        scegliSchermo(s)
        setDomanda(null)
        void inVlc(domanda.v, domanda.file, domanda.episodio)
      }} />}
      {lettore && inVisione && <Lettore anime={inVisione.anime} aperto={lettore} conta={siSegna(inVisione, lettoreFile, lettore.episodio)}
        collega={() => chiama('POST', `/file/${lettore.file}/collegamento?anime=${inVisione.anime_id}`)} preferenze={`/anime/${inVisione.anime_id}/preferenze`} salvataggio={`/visioni/${inVisione.id}/video`} chiudi={chiudiLettore} visto={() => carica()} passaAVlc={() => { sulWeb(inVisione, lettore.episodio, lettoreFile.speciale) }}
        avanti={segue && { episodio: segue.episodio, speciale: segue.speciale?.nome, perche: segue.perche, quando: uscita, apri: () => { if (segue.speciale) apriLettore(inVisione, { id: segue.speciale.id, luogo: 'archivio', nas: segue.speciale.nas, speciale: segue.speciale }, segue.episodio); else if (segue.file) apriLettore(inVisione, { id: segue.file.id, luogo: 'archivio', nas: segue.file.id }, segue.episodio, segue.file.fino) } }} messaggio={messaggio} />}
    </>
  )
}

function sottotitolo({ anime, vista_il, episodio, ripresa, prossimo }: Visione) {
  if (ripresa) return `${unico(anime) ? 'Interrotto' : prossimo?.speciale ? `Speciale interrotto` : `Ep. ${sigla(anime, episodio + 1)} interrotto`} a ${orologio(ripresa.secondi)}`
  if (anime.prossimo_ep && anime.prossimo_il && anime.prossimo_il > Date.now()) return `Ep. ${anime.prossimo_ep} in uscita ${tempo(anime.prossimo_il)}`
  if (vista_il) return `Visto ${tempo(vista_il)}`
  return infoAnime({ ...anime, episodi: null })
}

/** Prossimo episodio, nel browser. Se non si può, il messaggio dice perché. */
function Guarda({ v, guarda }: { v: Visione; guarda: Apre }) {
  if (!v.prossimo) return null
  const verbo = v.ripresa ? 'Riprendi' : 'Guarda'
  const da = v.ripresa ? ` da ${orologio(v.ripresa.secondi)}` : ''
  const quali = nomeProssimo(v)
  const testo = unico(v.anime) ? `${verbo} ${v.anime.titolo}${da}` : `${verbo} ${quali} di ${v.anime.titolo}${da}`
  return <button className="guarda" title={`${verbo} ${quali}${da} (${nomeLuogo[v.prossimo.nas === null ? 'locale' : 'archivio']})`} aria-label={testo} onClick={() => guarda(v, v.prossimo!, numeroProssimo(v))}><Icona nome="play" piena /></button>
}

function PiuUno({ v, avanza }: { v: Visione; avanza: (v: Visione) => void }) {
  if (unico(v.anime)) return <button className="piu" onClick={() => avanza(v)} title="Segna visto" aria-label={`Segna visto ${v.anime.titolo}`}><Icona nome="spunta" /></button>
  return (
    <button className="piu" onClick={() => avanza(v)} title={v.prossimo?.speciale ? `Segna visto ${nomeProssimo(v)}` : 'Segna visto il prossimo episodio'}
      aria-label={`Segna visto ${v.prossimo?.speciale ? nomeProssimo(v) : 'il prossimo episodio'} di ${v.anime.titolo}`}>+1</button>
  )
}

/** Casella disegnata sulla copertina durante la selezione multipla. */
const Spunta = ({ si }: { si: boolean }) => <span className="casella" data-si={si} aria-hidden="true">{si && <Icona nome="spunta" />}</span>

/** Punto esclamativo rosso accanto a NAS o Locale: la serie è finita ma non ci sono tutti gli episodi. */
function Mancano({ m }: { m: NonNullable<Visione['mancano']> }) {
  return <b className="manca" title={testoMancano(m)}><span aria-hidden="true">!</span><span className="nascosto">{testoMancano(m)}</span></b>
}
const testoMancano = (m: NonNullable<Visione['mancano']>) => (m.quanti === 1 ? `Manca l'episodio ${m.episodi}` : `Mancano ${m.quanti} episodi: ${m.episodi}`)

function testoProblemi({ anime, problemi }: Visione): string {
  const n = problemi!
  if (unico(anime)) return n.chiusi ? 'nel browser non si apre' : n.muti ? 'nel browser è senza audio' : 'su alcuni dispositivi può non aprirsi'
  const quanti = (x: number, uno: string, piu: string) => x > 0 && `${x === 1 ? '1 episodio' : `${x} episodi`} ${x === 1 ? uno : piu}`
  return [quanti(n.chiusi, 'non si apre', 'non si aprono'), quanti(n.muti, 'è senza audio', 'sono senza audio'), quanti(n.forse, 'dipende dal dispositivo', 'dipendono dal dispositivo')].filter(Boolean).join(', ')
}

/** Vista compatta: i dati stanno sulla copertina, il resto si legge nel suggerimento e nella scheda. */
function Copertina({ v, conStato, conConto, nomi, apri, scelto }: { scelto?: boolean; v: Visione; conStato: boolean; conConto: boolean; nomi: Map<number, string>; apri: () => void }) {
  const { titolo, copertina, episodi, usciti } = v.anime
  const mancanti = restano(v)
  const totale = episodi ?? usciti
  const con = v.amici.map((a) => nomi.get(a)).join(', ')
  const dettagli = [titolo, v.anime.romaji !== titolo && v.anime.romaji, sottotitolo(v), v.nuovo && `Nuovo episodio ${v.nuovo.episodio}`, mancanti > 0 && daVedere(mancanti), v.luoghi.length > 0 && v.luoghi.map((l) => nomeLuogo[l]).join(' e '), v.mancano && testoMancano(v.mancano), v.problemi && `Browser: ${testoProblemi(v)}`, con && `Con ${con}`].filter(Boolean).join('\n')
  const letto = [titolo, v.nuovo && `nuovo episodio ${v.nuovo.episodio}`, nomeStato(v.stato), !unico(v.anime) && (v.anime.stagioni ? v.episodio > 0 && `visto fino a ${sigla(v.anime, v.episodio)}` : `episodio ${v.episodio}${episodi ? ` di ${episodi}` : ''}`), v.voto && `voto ${v.voto}`,
    v.rewatch && 'rewatch', v.lingue.map(nomeLingua).join(' e '), v.mancano && testoMancano(v.mancano), v.problemi && `browser: ${testoProblemi(v)}`, con && `con ${con}`].filter(Boolean).join(', ')
  return (
    <button className="apri" onClick={apri} title={dettagli} aria-label={letto} aria-pressed={scelto}>
      <span className="copertina">
        {scelto !== undefined && <Spunta si={scelto} />}
        <img src={copertina ?? undefined} alt="" loading="lazy" width="120" height="180" />
        <Nuovo v={v} corto />
        <span className="segni">
          {v.voto && <i><Icona nome="stella" piena />{v.voto}</i>}
          {v.rewatch ? <i><Icona nome="ripeti" /></i> : null}
          {sigleLingue(v.lingue) && <i title={v.lingue.map(nomeLingua).join(', ')}>{sigleLingue(v.lingue)}</i>}
          {v.mancano && <i><b className="manca">!</b></i>}
          {con && <i><Icona nome="amici" />{v.amici.length}</i>}
        </span>
        {!unico(v.anime) && <i className="episodi">{v.anime.stagioni && v.episodio > 0 ? sigla(v.anime, v.episodio) : `${v.episodio}/${episodi ?? '?'}`}</i>}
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
  // Di un film conta solo se è stato visto: lo dice già lo stato.
  if (unico(v.anime)) return <span className="progresso">{v.stato === 'completato' && <span className="quanti"><Icona nome="spunta" />Visto</span>}</span>
  return (
    <span className="progresso">
      <span><strong>Ep. {v.episodio ? sigla(v.anime, v.episodio) : 0}</strong> / {episodi ?? (usciti ? `${usciti} usciti` : '?')}</span>
      {(v.stato === 'in_corso' || v.stato === 'in_pausa') && (mancanti > 0
        ? <span className="quanti"><span className="trattini" aria-hidden="true">{Array.from({ length: Math.min(mancanti, 5) }, (_, i) => <i key={i} />)}</span>{daVedere(mancanti)}</span>
        : usciti !== null && <span className="quanti"><Icona nome="spunta" />In pari</span>)}
    </span>
  )
}
