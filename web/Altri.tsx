import { useDeferredValue, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  STATI, TIPI, chiama, dopo, infoAnime, nomeEpisodi, nomeLuogo, sigla, tempo, data,
  type Anime, type DatiScheda, type Luogo, type Stato, type Tipo, type Visione,
} from './api.ts'
import { Finestra, useAzione, type Apre } from './Pannelli.tsx'
import { SOLO_VLC, fileEpisodio, unFile } from './guarda.ts'
import { Pezzo } from './Pezzo.tsx'
import { useSchermo } from './schermo.ts'
import { Icona } from './Icone.tsx'
import { SpostamentiNas } from './SpostamentiNas.tsx'

/*
 * Altri video: film, telefilm, cartoni, spettacoli, documentari e video personali.
 * Qui stanno le parti che gli anime non hanno: conferma in gruppo, stagioni in una scheda sola, dati scritti a mano.
 */

interface Candidato {
  tipo: 'tv' | 'movie'; id: number; titolo: string; originale: string | null; anno: number | null; copertina: string | null; trama: string | null; giapponese: boolean
}
type StatoOpera = 'nuova' | 'sicura' | 'dubbia' | 'senza' | 'dopo' | 'ignorata'
interface Opera {
  chiave: string; titolo: string; anno: number | null; serie: boolean; privata: boolean; quanti: number; stagioni: number[]; dischi: number
  luoghi: Luogo[]; dove: string[]; esempio: string; stato: StatoOpera; tipo: Tipo; scelto: Candidato | null; candidati: Candidato[]
  anime: { animeId: number | null; anilistId: number | null; titolo: string } | null; scheda: number | null
}
interface Ricerca { cosa: 'ricerca' | 'dati' | null; fatti: number; totale: number; errore: string | null; chiave: boolean }
interface Dati { ricerca: Ricerca; opere: Opera[]; radici: { nome: string; scrivibile?: boolean; letta_il: number | null; errore: string | null }[] }
interface Scelta { chiave: string; come: 'tmdb' | 'mano' | 'anime' | 'scheda'; tipo?: Tipo; tmdb?: { tipo: 'tv' | 'movie'; id: number }; titolo?: string; animeId?: number; anilistId?: number }

const semplice = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
type Elenco = 'sicura' | 'dubbia' | 'senza' | 'privata' | 'dopo' | 'ignorata'
const ELENCHI: { id: Elenco; nome: string; spiega: string; vuoto: string }[] = [
  { id: 'sicura', nome: 'Pronti', spiega: 'Il titolo coincide. Scorri l\'elenco, togli la spunta a ciò che non torna e conferma tutto insieme.', vuoto: 'Niente da confermare.' },
  { id: 'dubbia', nome: 'Da controllare', spiega: 'La proposta può essere sbagliata, per esempio se esistono più film con lo stesso titolo. Spunta quelle giuste, per le altre premi Scegli.', vuoto: 'Niente da controllare.' },
  { id: 'senza', nome: 'Senza dati', spiega: 'Su TMDB non ho trovato niente. Puoi cercare tu, oppure aggiungerli con il nome del file.', vuoto: 'Niente da mostrare qui.' },
  { id: 'privata', nome: 'Personali', spiega: 'Video fatti in casa: non vengono mai cercati su internet. Si aggiungono con il nome del file.', vuoto: 'Nessun video personale da aggiungere.' },
  { id: 'dopo', nome: 'Più tardi', spiega: 'Li hai messi da parte. Restano qui finché non li confermi.', vuoto: 'Non hai messo da parte niente.' },
  { id: 'ignorata', nome: 'Ignorati', spiega: 'Non entrano nella lista e non vengono più proposti.', vuoto: 'Non hai ignorato niente.' },
]
const elencoDi = (o: Opera): Elenco | null => (o.stato === 'dopo' || o.stato === 'ignorata' ? o.stato : o.privata ? 'privata' : o.stato === 'nuova' ? null : o.stato)

/** Segue la ricerca mentre va avanti da sola sul server. */
function useRicerca(ricerca: Ricerca | undefined, fine: () => void) {
  const [ora, setOra] = useState<Ricerca | undefined>(ricerca)
  useEffect(() => setOra(ricerca), [ricerca])
  const attiva = Boolean(ora?.cosa)
  useEffect(() => {
    if (!attiva) return
    const t = setInterval(async () => {
      try {
        const r = await chiama<Ricerca>('GET', '/altri/stato')
        setOra(r)
        if (!r.cosa) fine()
      } catch { /* al prossimo giro */ }
    }, 1000)
    return () => clearInterval(t)
  }, [attiva])
  return [ora, setOra] as const
}

function Avanzamento({ r }: { r: Ricerca }) {
  if (!r.cosa) return null
  const testo = r.cosa === 'ricerca' ? 'Cerco i titoli su TMDB' : 'Scarico trame ed episodi'
  // Chi usa un lettore di schermo sente una frase ogni tanto, non ogni numero.
  const decina = Math.floor(r.fatti / Math.max(1, r.totale) * 10) * 10
  return (
    <div className="avanza">
      <p aria-hidden="true">{testo}: {r.fatti} di {r.totale}</p>
      <progress value={r.fatti} max={r.totale} aria-label={testo} />
      <span className="nascosto" role="status">{testo}, {decina} per cento</span>
      {r.cosa === 'dati' && <small>Puoi chiudere: continua da solo.</small>}
    </div>
  )
}

export function AbbinaAltri({ visioni, chiudi, carica, impostazioni, avvisa, messaggio }: {
  visioni: Visione[]; chiudi: () => void; carica: () => Promise<void>; impostazioni: () => void; avvisa: (testo: string) => void; messaggio: ReactNode
}) {
  const [dati, setDati] = useState<Dati | null>(null)
  const [elenco, setElenco] = useState<Elenco>('sicura')
  const [cerca, setCerca] = useState('')
  const [scelti, setScelti] = useState(new Set<string>())
  const [tipi, setTipi] = useState(new Map<string, Tipo>())
  const [aperta, setAperta] = useState<string | null>(null)
  const { errore, occupato, esegui } = useAzione(carica)
  const viste = useRef(new Set<string>())

  const mostra = (d: Dati) => {
    setDati(d)
    setAperta(null)
    // Le caselle toccate a mano restano com'erano anche dopo aver riletto l'elenco.
    setScelti((prima) => {
      const c = new Set([...prima].filter((k) => d.opere.some((o) => o.chiave === k)))
      for (const o of d.opere) if (o.stato === 'sicura' && !viste.current.has(o.chiave)) { viste.current.add(o.chiave); c.add(o.chiave) }
      return c
    })
  }
  const leggi = async () => mostra(await chiama<Dati>('GET', '/altri'))
  const rileggi = () => { void esegui(leggi) }
  useEffect(rileggi, [])
  const [ricerca, setRicerca] = useRicerca(dati?.ricerca, rileggi)

  const opere = dati?.opere ?? []
  const nuove = opere.filter((o) => o.stato === 'nuova').length
  const testo = semplice(useDeferredValue(cerca).trim())
  const visibili = opere.filter((o) => elencoDi(o) === elenco && (!testo || [o.titolo, o.scelto?.titolo, o.esempio, ...o.dove].some((t) => t && semplice(t).includes(testo))))
  // Le caselle agiscono solo su ciò che si vede.
  const attive = visibili.filter((o) => scelti.has(o.chiave))
  const spunta = (o: Opera, si: boolean) => { const n = new Set(scelti); si ? n.add(o.chiave) : n.delete(o.chiave); setScelti(n) }
  const tipoDi = (o: Opera) => tipi.get(o.chiave) ?? o.tipo

  const comeDi = (o: Opera): Scelta => {
    const base = { chiave: o.chiave, tipo: tipoDi(o) }
    if (!o.scelto || o.privata) return { ...base, come: 'mano' }
    if (o.scelto.giapponese && !o.serie && o.anime && (o.anime.animeId || o.anime.anilistId)) return { chiave: o.chiave, come: 'anime', animeId: o.anime.animeId ?? undefined, anilistId: o.anime.anilistId ?? undefined }
    return { ...base, come: 'tmdb', tmdb: { tipo: o.scelto.tipo, id: o.scelto.id } }
  }
  const conferma = (scelte: Scelta[]) => esegui(async () => {
    const { schede } = await chiama<{ schede: number[] }>('POST', '/altri/conferma', { scelte })
    await leggi()
    avvisa(schede.length === 1 ? 'Aggiunto alla lista, tra quelli da guardare' : `${schede.length} titoli aggiunti alla lista, tra quelli da guardare`)
  })
  const segna = (chiavi: string[], come: 'dopo' | 'ignorata' | 'cercata') => esegui(async () => { await chiama('POST', '/altri/segna', { chiavi, come }); await leggi() })
  const avviaRicerca = () => esegui(async () => { setRicerca(await chiama<Ricerca>('POST', '/altri/cerca', {})) })

  const riga = (o: Opera) => {
    const id = `o-${o.chiave}`
    const c = o.privata ? null : o.scelto
    const versoAnime = c?.giapponese && !o.serie
    const gia = o.scheda !== null ? visioni.find((v) => v.anime_id === o.scheda) : undefined
    return (
      <li key={o.chiave}>
        <div className="opera">
          <input type="checkbox" id={id} checked={scelti.has(o.chiave)} disabled={occupato} onChange={(e) => spunta(o, e.target.checked)} />
          <span className="locandina">{c?.copertina && <img src={c.copertina.replace('/w342', '/w154')} alt="" loading="lazy" width="48" height="72" />}</span>
          <label htmlFor={id}>
            <strong>{c ? c.titolo : o.titolo}</strong>
            {c && <small>{[c.originale !== c.titolo && c.originale, c.anno].filter(Boolean).join(' · ')}</small>}
            <small className="dal-file">{o.serie ? o.titolo : o.esempio}</small>
            <small>{[o.dove.join(', ').slice(0, 90), o.serie && `${o.quanti} file`, o.stagioni.length > 1 && `${o.stagioni.filter((s) => s > 0).length} stagioni`, !o.serie && o.quanti > 1 && `${o.quanti} versioni`].filter(Boolean).join(' · ')}</small>
            {o.dischi > 0 && <small>{o.dischi === 1 ? '1 immagine' : `${o.dischi} immagini`} di disco (ISO): si vedono nella scheda ma non si possono aprire</small>}
            {versoAnime && <small className="nota-anime">È un anime: va nella sezione Anime{o.anime?.animeId ? ', nella scheda che hai già' : ''}</small>}
            {gia && <small className="nota-anime">Si aggiunge come altra versione a {gia.anime.titolo}</small>}
          </label>
          <div className="azioni">
            {!versoAnime && !gia && (
              <label className="tipo-opera"><span className="nascosto">Tipo di {c?.titolo ?? o.titolo}</span>
                <select value={tipoDi(o)} disabled={occupato} onChange={(e) => setTipi(new Map(tipi).set(o.chiave, e.target.value as Tipo))}>
                  {TIPI.map((t) => <option key={t.id} value={t.id}>{t.uno}</option>)}
                </select>
              </label>
            )}
            <button disabled={occupato} aria-expanded={aperta === o.chiave} aria-label={`Scegli i dati di ${o.titolo}`} onClick={() => setAperta(aperta === o.chiave ? null : o.chiave)}>Scegli</button>
          </div>
        </div>
        {aperta === o.chiave && <ScegliDati o={o} tipo={tipoDi(o)} visioni={visioni} occupato={occupato} conChiave={Boolean(ricerca?.chiave)} conferma={(s) => conferma([s])} />}
      </li>
    )
  }
  const info = ELENCHI.find((e) => e.id === elenco)!
  const quanti = (e: Elenco) => opere.filter((o) => elencoDi(o) === e).length
  const tutte = visibili.length > 0 && attive.length === visibili.length

  return (
    <Finestra titolo="Film, telefilm e altri file" chiudi={chiudi} larga>
      <div className="carica">
        <div className="radici">
          {dati?.radici.map((r) => (
            <p key={r.nome} className={r.errore ? 'errore' : 'tenue'}>
              Cartella {r.nome}{r.scrivibile ? '' : ', in sola lettura'}: {r.errore ? `non raggiungibile (${r.errore}). ${r.letta_il ? `Uso l'elenco letto ${tempo(r.letta_il)}` : ''}` : r.letta_il ? `letta ${tempo(r.letta_il)}` : 'non ancora letta'}
            </p>
          ))}
          {dati?.radici.length === 0 && <p className="tenue">Le cartelle Film e Telefilm non sono ancora collegate: vanno aggiunte alla configurazione dell'app sul NAS.</p>}
        </div>
        <button disabled={occupato} onClick={() => esegui(async () => mostra(await chiama<Dati>('POST', '/altri/scansiona')))}>Rileggi le cartelle</button>
      </div>
      <SpostamentiNas carica={carica} />
      {errore}
      {!dati && !errore && <p role="status">Leggo l'elenco dei file…</p>}
      {ricerca && <Avanzamento r={ricerca} />}
      {ricerca?.errore && !ricerca.cosa && <div className="guasto" role="alert"><p>TMDB non ha risposto: {ricerca.errore}</p><button disabled={occupato} onClick={avviaRicerca}>Riprova</button></div>}
      {dati && ricerca && !ricerca.cosa && nuove > 0 && (ricerca.chiave
        ? <div className="uscita">
            <div><strong>{nuove === 1 ? '1 titolo da cercare' : `${nuove} titoli da cercare`}</strong><br />
              <small>Cerco su TMDB titolo italiano, copertina e trama. A TMDB arrivano solo i titoli; i video personali restano fuori.</small></div>
            <div className="azioni"><button className="primario" disabled={occupato} onClick={avviaRicerca}><Icona nome="cerca" />Cerca i dati</button></div>
          </div>
        : <p>Per proporre titoli, copertine e trame serve la chiave TMDB. <button className="collegamento" onClick={impostazioni}>Aggiungila nelle Impostazioni</button>.</p>)}

      {dati && opere.length === 0 && <p>Non c'è niente da abbinare: tutti i file sono già collegati.</p>}
      {opere.length > 0 && <>
        <div className="stati a-capo" role="group" aria-label="Elenchi">
          {ELENCHI.filter((e) => e.id === elenco || quanti(e.id) > 0).map((e) => (
            <button key={e.id} aria-pressed={elenco === e.id} onClick={() => { setElenco(e.id); setAperta(null) }}>{e.nome} <span>{quanti(e.id)}</span></button>
          ))}
        </div>
        <label>Cerca per titolo, nome del file o cartella
          <input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} />
        </label>
        {visibili.length > 0 ? <>
          <p className="tenue">{info.spiega}</p>
          <button className="tutti" disabled={occupato} onClick={() => { const n = new Set(scelti); for (const o of visibili) tutte ? n.delete(o.chiave) : n.add(o.chiave); setScelti(n) }}>
            {tutte ? 'Togli tutte le spunte' : `Seleziona tutti (${visibili.length})`}
          </button>
          <ul className="righe opere">{visibili.map(riga)}</ul>
        </> : <p className="tenue" role="status">{testo ? 'Nessun risultato in questo elenco.' : info.vuoto}</p>}
        {visibili.length > 0 && (
          <div className="conferma">
            {elenco === 'ignorata'
              ? <button className="primario" disabled={occupato || !attive.length} onClick={() => segna(attive.map((o) => o.chiave), 'cercata')}>Riproponi ({attive.length})</button>
              : <>
                  <button className="primario" disabled={occupato || !attive.length} onClick={() => conferma(attive.map(comeDi))}>{occupato ? 'Un momento…' : `Conferma ${attive.length}`}</button>
                  {elenco !== 'dopo' && <button disabled={occupato || !attive.length} onClick={() => segna(attive.map((o) => o.chiave), 'dopo')}>Più tardi</button>}
                  <button disabled={occupato || !attive.length} onClick={() => segna(attive.map((o) => o.chiave), 'ignorata')}>Ignora</button>
                </>}
            <span className="tenue">I file non vengono toccati.</span>
          </div>
        )}
      </>}
      {messaggio}
    </Finestra>
  )
}

/** Risultati di TMDB tra cui scegliere, con la ricerca libera. */
function CercaTmdb({ iniziale, serie, scegliSerie, candidati, occupato, scegli, verbo }: {
  iniziale: string; serie: boolean; scegliSerie?: (s: boolean) => void; candidati: Candidato[]; occupato: boolean; scegli: (c: Candidato) => void; verbo: string
}) {
  const [testo, setTesto] = useState(iniziale)
  const [trovati, setTrovati] = useState<Candidato[] | null>(null)
  const [problema, setProblema] = useState('')
  const [cerco, setCerco] = useState(false)
  useEffect(() => setTrovati(null), [serie])
  const vai = async (e: FormEvent) => {
    e.preventDefault()
    if (!testo.trim()) return
    setProblema(''); setCerco(true)
    try { setTrovati(await chiama('GET', `/altri/trova?tipo=${serie ? 'tv' : 'movie'}&q=${encodeURIComponent(testo.trim())}`)) } catch (x) { setProblema((x as Error).message) } finally { setCerco(false) }
  }
  const elenco = trovati ?? candidati
  return <>
    <form onSubmit={vai} className="cerca-tmdb">
      {scegliSerie && (
        <fieldset><legend>Che cosa cerchi</legend>
          <label className="scelta"><input type="radio" name="che" checked={!serie} onChange={() => scegliSerie(false)} />Film, spettacolo o documentario</label>
          <label className="scelta"><input type="radio" name="che" checked={serie} onChange={() => scegliSerie(true)} />Serie, con più episodi</label>
        </fieldset>
      )}
      <div className="riga">
        <label>{serie ? 'Titolo della serie' : 'Titolo del film'}, in italiano o in inglese
          <input type="search" data-fuoco value={testo} onChange={(e) => setTesto(e.target.value)} />
        </label>
        <button disabled={cerco || !testo.trim()}>{cerco ? 'Cerco…' : 'Cerca'}</button>
      </div>
    </form>
    {problema && <p className="errore" role="alert">{problema}</p>}
    {trovati?.length === 0 && <p role="status">Nessun risultato su TMDB. Prova con meno parole o con il titolo originale.</p>}
    <ul className="righe trovati">
      {elenco.map((c) => (
        <li key={c.tipo + c.id}>
          <span className="locandina piccola">{c.copertina && <img src={c.copertina.replace('/w342', '/w154')} alt="" loading="lazy" width="40" height="58" />}</span>
          <span>{c.titolo}<small>{[c.originale !== c.titolo && c.originale, c.anno ?? 'anno ignoto', c.giapponese && 'anime'].filter(Boolean).join(' · ')}</small>{c.trama && <small className="due-righe">{c.trama}</small>}</span>
          <button type="button" disabled={occupato} aria-label={`${verbo} ${c.titolo}${c.anno ? `, ${c.anno}` : ''}`} onClick={() => scegli(c)}>{verbo}</button>
        </li>
      ))}
    </ul>
  </>
}

function ScegliDati({ o, tipo, visioni, occupato, conChiave, conferma }: { o: Opera; tipo: Tipo; visioni: Visione[]; occupato: boolean; conChiave: boolean; conferma: (s: Scelta) => void }) {
  const [titolo, setTitolo] = useState(o.titolo)
  const [parola, setParola] = useState('')
  const q = semplice(parola.trim())
  const mie = !q ? [] : [...new Map(visioni.map((v) => [v.anime_id, v.anime])).values()]
    .filter((a) => (o.serie ? a.tipo !== 'anime' && a.formato === 'TV' : a.tipo === 'anime' ? a.episodi === 1 : a.formato !== 'TV') && semplice([a.titolo, a.originale, a.romaji, a.inglese].join(' ')).includes(q)).slice(0, 8)
  return (
    <div className="scegli">
      {!o.privata && conChiave && <CercaTmdb iniziale={o.titolo} serie={o.serie} candidati={o.candidati} occupato={occupato} verbo="Usa"
        scegli={(c) => conferma(c.giapponese && !o.serie
          ? { chiave: o.chiave, come: 'anime', tmdb: { tipo: c.tipo, id: c.id }, titolo: c.titolo }
          : { chiave: o.chiave, come: 'tmdb', tipo, tmdb: { tipo: c.tipo, id: c.id } })} />}
      <form className="riga" onSubmit={(e) => { e.preventDefault(); conferma({ chiave: o.chiave, come: 'mano', tipo, titolo }) }}>
        <label>{o.privata ? 'Titolo nella lista' : 'Oppure aggiungi senza dati, con questo titolo'}
          <input value={titolo} maxLength={300} onChange={(e) => setTitolo(e.target.value)} />
        </label>
        <button disabled={occupato || !titolo.trim()}>Aggiungi</button>
      </form>
      <label>Oppure collega i file a una scheda che hai già
        <input type="search" value={parola} placeholder="Cerca nella tua lista" onChange={(e) => setParola(e.target.value)} />
      </label>
      {q && mie.length === 0 && <p className="tenue" role="status">Nessuna scheda adatta con queste parole.</p>}
      {mie.length > 0 && <ul className="righe">{mie.map((a) => (
        <li key={a.id}><span>{a.titolo}<small>{infoAnime(a)}</small></span>
          <button disabled={occupato} aria-label={`Collega a ${a.titolo}`} onClick={() => conferma({ chiave: o.chiave, come: a.tipo === 'anime' ? 'anime' : 'scheda', animeId: a.id })}>Collega</button></li>
      ))}</ul>}
    </div>
  )
}

export function AggiungiAltro({ chiudi, carica, apri }: { chiudi: () => void; carica: () => Promise<void>; apri: (id: number) => void }) {
  const [serie, setSerie] = useState(false)
  const [stato, setStato] = useState<Stato>('da_guardare')
  const [titolo, setTitolo] = useState('')
  const [tipo, setTipo] = useState<Tipo>('film')
  const { errore, occupato, esegui } = useAzione(carica)
  const crea = async (corpo: object) => {
    const r = await esegui(() => chiama<{ id: number }>('POST', '/altri', { stato, ...corpo }))
    if (r) apri(r.id)
  }
  return (
    <Finestra titolo="Aggiungi film o serie" chiudi={chiudi}>
      <label className="in-linea">Aggiungi come
        <select value={stato} onChange={(e) => setStato(e.target.value as Stato)}>{STATI.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</select>
      </label>
      {errore}
      <CercaTmdb iniziale="" serie={serie} scegliSerie={setSerie} candidati={[]} occupato={occupato} verbo="Aggiungi"
        scegli={(c) => crea({ tipo: serie ? 'telefilm' : 'film', tmdb: { tipo: c.tipo, id: c.id } })} />
      <details>
        <summary>Non lo trovi? Scrivilo a mano</summary>
        <form className="correzioni" onSubmit={(e) => { e.preventDefault(); if (titolo.trim()) void crea({ tipo, titolo, serie: serie && tipo !== 'film' && tipo !== 'amatoriale' }) }}>
          <label>Titolo<input value={titolo} maxLength={300} onChange={(e) => setTitolo(e.target.value)} /></label>
          <label>Tipo<select value={tipo} onChange={(e) => { const t = e.target.value as Tipo; setTipo(t); setSerie(t === 'telefilm' || t === 'cartone') }}>{TIPI.map((t) => <option key={t.id} value={t.id}>{t.uno}</option>)}</select></label>
          <button disabled={occupato || !titolo.trim()}>Aggiungi alla lista</button>
        </form>
      </details>
    </Finestra>
  )
}

// ---------- Scheda ----------

/** "Serie - 4x15 (S1) - Il ponte.mp4" -> "Il ponte" */
const nomeSpeciale = (nome: string) => /\d+x\d+\w*(?:\s*\(S\d+\))?\s*-\s*(.+)\.\w+$/i.exec(nome)?.[1] ?? nome.replace(/\.\w+$/, '')

/** Stagioni con dentro gli episodi. Se ne apre una per volta: con 9 stagioni la scheda resta corta. */
export function Stagioni({ v, scheda, guarda }: { v: Visione; scheda: DatiScheda; guarda: Apre }) {
  const stagioni = v.anime.stagioni ?? []
  const qui = useSchermo() === 'qui'
  const prossima = v.stato === 'completato' ? undefined : stagioni.find((s) => v.episodio + 1 >= s.primo && v.episodio + 1 < s.primo + s.episodi)
  const [aperta, setAperta] = useState<number | null>(prossima?.numero ?? (stagioni.length === 1 ? stagioni[0].numero : null))
  const tutti = (scheda.riepiloghi ?? []).filter((r) => !qui || r.luogo === 'archivio')
  // Con una stagione vera stanno al loro posto tra gli episodi; gli altri in un gruppo a parte.
  const suoi = (s: (typeof stagioni)[number]) => tutti.filter((r) => r.stagione === s.numero && r.episodio >= s.primo - 1 && r.episodio < s.primo + s.episodi)
  const alPosto = new Set(stagioni.flatMap(suoi))
  const speciali = tutti.filter((r) => !alPosto.has(r))
  const speciale = (r: (typeof tutti)[number]) => {
    const nome = nomeSpeciale(r.nome)
    return (
      <li key={`s${r.id}`} data-visto={r.episodio < v.episodio}>
        <span>{nome}<small>Speciale, non conta come episodio</small></span>
        <button className="guarda" title={`Guarda ${nome}`} aria-label={`Guarda lo speciale ${nome}`} onClick={() => guarda(v, unFile(r), dopo(r.episodio))}><Icona nome="play" piena /></button>
      </li>
    )
  }
  const testi = new Map(scheda.episodi.map((e) => [e.numero, e]))
  const file = new Map<number, DatiScheda['file']>()
  for (const f of scheda.file) if (!qui || f.luogo === 'archivio') file.set(f.episodio, [...(file.get(f.episodio) ?? []), f])
  for (const f of scheda.versioni ?? []) {
    const e = file.get(f.episodio)
    if (e && !e.some((x) => x.id === f.id) && (!qui || f.luogo === 'archivio')) e.push(f)
  }
  const mancano = new Set(scheda.luoghi.flatMap((l) => l.mancano))
  const oggi = new Date().toISOString().slice(0, 10)
  const riga = (n: number) => {
    const e = testi.get(n)
    const suoi = file.get(n) ?? []
    const visto = n <= v.episodio
    const f = suoi[0]
    const info = [visto && 'Visto', mancano.has(n) && 'Manca il file', f?.da && f.fino! > f.da && `Nello stesso file: ${sigla(v.anime, f.da)}-${sigla(v.anime, f.fino!)}`,
      f && (SOLO_VLC.test(f.nome) && suoi.length === 1 ? 'Si apre solo in VLC' : suoi.every((x) => x.luogo === 'locale') && 'Solo sul PC'), e?.data && (e.data > oggi ? `Esce il ${data(Date.parse(e.data))}` : data(Date.parse(e.data)))].filter(Boolean).join(' · ')
    const titolo = <>{sigla(v.anime, n)}{e?.titolo && ` ${e.titolo}`}{info && <small className={mancano.has(n) ? 'errore' : undefined}>{info}</small>}</>
    const altro = suoi.length > 1
    return (
      <li key={n} data-visto={visto}>
        {e?.trama || altro
          ? <details><summary>{titolo}</summary>
              {e?.trama && <p lang={e.inglese ? 'en' : undefined}>{e.trama}</p>}
              {altro && <div className="azioni" role="group" aria-label={`Versioni di ${sigla(v.anime, n)}`}>{suoi.map((x, i) => <button key={x.id} title={x.nome} onClick={() => guarda(v, unFile(x), n)}><Icona nome="play" />Versione {i + 1}</button>)}</div>}
            </details>
          : <span>{titolo}</span>}
        {f && <button className="guarda" title={`Guarda ${sigla(v.anime, n)}`} aria-label={`Guarda ${nomeEpisodi(v.anime, n)}${e?.titolo ? `, ${e.titolo}` : ''}`} onClick={() => guarda(v, fileEpisodio(scheda, n)!, n)}><Icona nome="play" piena /></button>}
      </li>
    )
  }
  return (
    <Pezzo titolo="Stagioni ed episodi" stato={[stagioni.length === 1 ? '1 stagione' : `${stagioni.length} stagioni`, prossima && `il prossimo è ${sigla(v.anime, v.episodio + 1)}`, mancano.size > 0 && (mancano.size === 1 ? 'manca un episodio' : `mancano ${mancano.size} episodi`)].filter(Boolean).join(' · ')} grave={mancano.size > 0}>
      {stagioni.length === 0 && <p className="tenue">Il numero di episodi non è ancora noto. Puoi scriverlo in fondo, in Altro, Modifica i dati.</p>}
      <ul className="stagioni">
        {stagioni.map((s) => {
          const visti = Math.max(0, Math.min(s.episodi, v.episodio - s.primo + 1))
          const via = [...mancano].filter((n) => n >= s.primo && n < s.primo + s.episodi).length
          const disco = scheda.dischi?.filter((d) => d.stagione === s.numero) ?? []
          return (
            <li key={s.numero}>
              <button className="stagione" aria-expanded={aperta === s.numero} onClick={() => setAperta(aperta === s.numero ? null : s.numero)}>
                <strong>Stagione {s.numero}</strong>
                <small>{visti === s.episodi ? <><Icona nome="spunta" />Vista, {s.episodi} episodi</> : `${visti ? `${visti} visti su ` : ''}${s.episodi} episodi`}{via > 0 && <span className="errore"> · {via === 1 ? 'ne manca 1' : `ne mancano ${via}`}</span>}{disco.length > 0 && ' · su disco ISO'}</small>
                <Icona nome="freccia" />
              </button>
              {aperta === s.numero && <>
                {disco.length > 0 && <p className="tenue">Questa stagione è in {disco.length === 1 ? 'un\'immagine' : `${disco.length} immagini`} di disco (ISO), che l'app non può aprire: {disco.map((d) => d.nome).join(', ')}.</p>}
                <ol className="righe episodi">{Array.from({ length: s.episodi + 1 }, (_, i) => s.primo - 1 + i).flatMap((n) => [...(n >= s.primo ? [riga(n)] : []), ...suoi(s).filter((r) => r.episodio === n).map(speciale)])}</ol>
              </>}
            </li>
          )
        })}
        {speciali.length > 0 && (
          <li>
            <button className="stagione" aria-expanded={aperta === 0} onClick={() => setAperta(aperta === 0 ? null : 0)}><strong>Speciali</strong><small>{speciali.length}, non contano come episodi</small><Icona nome="freccia" /></button>
            {aperta === 0 && <ul className="righe episodi">{speciali.map((f) => (
              <li key={f.id}><span>{f.nome.replace(/\.\w+$/, '')}</span><button className="guarda" aria-label={`Guarda ${f.nome}`} onClick={() => guarda(v, unFile(f), dopo(f.episodio))}><Icona nome="play" piena /></button></li>
            ))}</ul>}
          </li>
        )}
      </ul>
    </Pezzo>
  )
}

/** Stagione ed episodio al posto di un numero unico: "2x05" invece di 27. */
export function Punto({ v, occupato, vai }: { v: { episodio: number; anime: Pick<Anime, 'stagioni'> }; occupato: boolean; vai: (episodio: number) => void }) {
  const stagioni = v.anime.stagioni ?? []
  const s = stagioni.find((x) => v.episodio >= x.primo && v.episodio < x.primo + x.episodi)
  return (
    <div className="due-campi">
      <label>Visto fino alla stagione
        <select disabled={occupato} value={s?.numero ?? 0} onChange={(e) => { const x = stagioni.find((y) => y.numero === Number(e.target.value)); vai(x ? x.primo : 0) }}>
          <option value={0}>Non iniziato</option>
          {stagioni.map((x) => <option key={x.numero} value={x.numero}>{x.numero}</option>)}
        </select>
      </label>
      <label>Episodio
        <select disabled={occupato || !s} value={s ? v.episodio - s.primo + 1 : 0} onChange={(e) => vai(s!.primo + Number(e.target.value) - 1)}>
          {!s && <option value={0}>Nessuno</option>}
          {Array.from({ length: s?.episodi ?? 0 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
        </select>
      </label>
    </div>
  )
}

/** Più file dello stesso film: qualità o lingue diverse. */
export function Versioni({ v, scheda, guarda }: { v: Visione; scheda: DatiScheda; guarda: Apre }) {
  const qui = useSchermo() === 'qui'
  const file = (scheda.versioni ?? []).filter((f) => !qui || f.luogo === 'archivio')
  if (v.anime.stagioni || file.length < 2) return null
  return (
    <Pezzo titolo="Versioni" stato={`${file.length} file`}>
      <ul className="righe episodi">{file.map((f) => (
        <li key={f.id}><span>{f.nome}<small>{nomeLuogo[f.luogo]}{f.dove && f.dove !== '.' && ` · ${f.dove}`}{SOLO_VLC.test(f.nome) && ' · si apre solo in VLC'}</small></span>
          <button className="guarda" aria-label={`Guarda la versione ${f.nome}`} onClick={() => guarda(v, unFile(f), f.episodio)}><Icona nome="play" piena /></button></li>
      ))}</ul>
    </Pezzo>
  )
}

export function Modifica({ v, scheda, occupato, esegui, ricarica }: {
  v: Visione; scheda: DatiScheda; occupato: boolean; esegui: <T>(fn: () => Promise<T>) => Promise<T | undefined>; ricarica: () => Promise<void>
}) {
  const { anime } = v
  const [fatto, setFatto] = useState('')
  const [scollega, setScollega] = useState(false)
  const stagioni = anime.stagioni ?? []
  const [nuove, setNuove] = useState<number[]>([])
  const numeri = [...new Set([...stagioni.map((s) => s.numero), ...nuove])]
  const salva = (corpo: object, testo: string, dove = '', metodo = 'PATCH') => esegui(async () => {
    setFatto('')
    await chiama(metodo, `/altri/${anime.id}${dove}`, corpo)
    await ricarica()
    setFatto(testo)
  })
  const invia = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const testo = (k: string) => String(f.get(k) ?? '').trim()
    const corpo: Record<string, unknown> = {}
    if (testo('titolo') !== anime.titolo) corpo.titolo = testo('titolo')
    if (testo('tipo') !== anime.tipo) corpo.tipo = testo('tipo')
    const anno = Number(testo('anno')) || null
    if (anno !== anime.anno) corpo.anno = anno
    if ((testo('copertina') || null) !== anime.copertina) corpo.copertina = testo('copertina') || null
    if (testo('sinossi') !== (scheda.sinossi ?? '')) corpo.sinossi = testo('sinossi')
    const cambiate = numeri.flatMap((n) => {
      const x = testo(`s${n}`), prima = stagioni.find((s) => s.numero === n)?.episodi
      return x === String(prima ?? '') ? [] : [{ numero: n, episodi: x === '' ? null : Number(x) }]
    })
    if (cambiate.length) corpo.stagioni = cambiate
    if (!Object.keys(corpo).length) return setFatto('Non c\'era niente da salvare.')
    void salva(corpo, 'Modifiche salvate.').then(() => setNuove([]))
  }
  return (
    <details>
      <summary>Modifica i dati</summary>
      <div className="correzioni">
        <form key={JSON.stringify([anime, scheda.sinossi])} onSubmit={invia}>
          <label>Titolo<input name="titolo" defaultValue={anime.titolo} maxLength={300} /></label>
          <label>Tipo<select name="tipo" defaultValue={anime.tipo}>{TIPI.map((t) => <option key={t.id} value={t.id}>{t.uno}</option>)}</select></label>
          <label>Anno<input name="anno" type="number" min="1880" max="2100" defaultValue={anime.anno ?? ''} /></label>
          <label>Indirizzo della copertina<input name="copertina" type="url" placeholder="https://" defaultValue={anime.copertina ?? ''} /></label>
          <label>Trama<textarea name="sinossi" rows={5} maxLength={10000} defaultValue={scheda.sinossi ?? ''} /></label>
          {anime.formato === 'TV' && <fieldset className="episodi-stagioni">
            <legend>Episodi per stagione. Vuoto: torna il numero automatico.</legend>
            {numeri.map((n) => <label key={n}>Stagione {n}<input name={`s${n}`} type="number" min="0" max="2000" defaultValue={stagioni.find((s) => s.numero === n)?.episodi ?? ''} /></label>)}
            <button type="button" onClick={() => setNuove([...nuove, Math.max(0, ...numeri) + 1])}><Icona nome="piu" />Stagione {Math.max(0, ...numeri) + 1}</button>
          </fieldset>}
          <button className="primario" disabled={occupato}>Salva modifiche</button>
        </form>
        {scheda.chiaveTmdb && anime.tipo !== 'amatoriale' && (
          <form className="riga" key={scheda.tmdb?.url} onSubmit={(e) => { e.preventDefault(); void salva({ url: String(new FormData(e.currentTarget).get('url')) }, 'Dati aggiornati da TMDB.', '/tmdb', 'PUT') }}>
            <label>Pagina su TMDB da cui prendere i dati
              <input name="url" type="url" required placeholder={`https://www.themoviedb.org/${anime.formato === 'TV' ? 'tv' : 'movie'}/…`} defaultValue={scheda.tmdb?.url} />
            </label>
            <button disabled={occupato}>Usa questa</button>
          </form>
        )}
        {scheda.file.length > 0 && (scollega
          ? <div className="azioni"><span>Scollegare tutti i file? La scheda resta, i file tornano tra quelli da abbinare.</span>
              <button className="pericolo" disabled={occupato} onClick={() => { setScollega(false); void salva({}, 'File scollegati.', '/scollega', 'POST') }}>Scollega</button><button onClick={() => setScollega(false)}>Annulla</button></div>
          : <div className="azioni"><button onClick={() => setScollega(true)}>Scollega i file</button></div>)}
        {fatto && <p className="riuscito" role="status">{fatto}</p>}
      </div>
    </details>
  )
}

/** Barra della selezione multipla: cambia lo stato di molti titoli insieme. */
export function Selezione({ scelti, mostrati, seleziona, applica, esci }: { scelti: number; mostrati: number; seleziona: (tutti: boolean) => void; applica: (s: Stato) => void; esci: () => void }) {
  const [stato, setStato] = useState<Stato>('completato')
  return (
    <div className="selezione" role="region" aria-label="Selezione multipla">
      <strong role="status">{scelti === 1 ? '1 selezionato' : `${scelti} selezionati`}</strong>
      <button onClick={() => seleziona(scelti < mostrati)}>{scelti < mostrati ? `Seleziona tutti (${mostrati})` : 'Togli tutti'}</button>
      <label><span>Segna come</span><select value={stato} onChange={(e) => setStato(e.target.value as Stato)}>{STATI.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</select></label>
      <button className="primario" disabled={!scelti} onClick={() => applica(stato)}>Applica</button>
      <button onClick={esci}><Icona nome="chiudi" />Esci</button>
    </div>
  )
}
