import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  STATI, altro, chiama, data, infoAnime, infoBreve, nomeEpisodi, sigla, unico, nomeLuogo, nomeStato, orologio, type Amico, type DatiScheda, type Episodio, type Stato, type Trovato, type Visione,
  dopo, numeroEpisodio, tratto,
} from './api.ts'
import { Modifica, Punto, Stagioni, Versioni } from './Altri.tsx'
import { TitoliEpisodi } from './TitoliEpisodi.tsx'
import { CollegaFile } from './FileSingoli.tsx'
import { Rinomina } from './Rinomina.tsx'
import { Archivia, Spostamenti } from './Archivia.tsx'
import { Uscita } from './Novita.tsx'
import { NelBrowser, TELEFONO, useQui, useSchermo } from './schermo.ts'
import { LingueNeiFile, MenuLingue } from './Lingue.tsx'
import { Icona, Romaji } from './Icone.tsx'
import { VisibileOspiti } from './Visibilita.tsx'

export function Finestra({ titolo, chiudi, laterale, larga, children }: {
  titolo: string; chiudi: () => void; laterale?: boolean; larga?: boolean; children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
    ref.current?.querySelector<HTMLElement>('[data-fuoco]')?.focus()
  }, [])
  return (
    <dialog ref={ref} className={laterale ? 'laterale' : larga ? 'larga' : ''} aria-label={titolo} onClose={chiudi}
      onMouseDown={(e) => { if (e.target === ref.current) ref.current?.close() }}>
      <div className="contenuto">
        <div className="testata">
          <h2>{titolo}</h2>
          <button onClick={() => ref.current?.close()}><Icona nome="chiudi" />Chiudi</button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

/** Esegue un'operazione, ricarica la lista e tiene l'eventuale errore da mostrare nel pannello. */
export function useAzione(carica: () => Promise<void>) {
  const [errore, setErrore] = useState('')
  const [occupato, setOccupato] = useState(false)
  const esegui = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setErrore('')
    setOccupato(true)
    try {
      const r = await fn()
      await carica()
      return r
    } catch (e) {
      setErrore((e as Error).message)
    } finally {
      setOccupato(false)
    }
  }
  return { errore: errore && <p className="errore" role="alert">{errore}</p>, occupato, esegui }
}

/** Le serie importate non hanno date: l'anno si può indicare qui, per le statistiche. */
function AnnoVisto({ v, occupato, salva }: { v: Visione; occupato: boolean; salva: (anno: number | null) => void }) {
  const adesso = new Date().getFullYear()
  const dal = (v.anime.anno ?? 1980) - 1
  return (
    <div className="campi">
      <label>Visto nel
        <select value={v.visto_anno ?? ''} disabled={occupato} onChange={(e) => salva(e.target.value ? Number(e.target.value) : null)}>
          <option value="">{v.finita_il && !(v.iniziata_il === v.finita_il && v.episodio > 12) ? `Automatico (${new Date(v.finita_il).getFullYear()})` : 'Non indicato'}</option>
          {Array.from({ length: Math.max(1, adesso - dal + 1) }, (_, i) => adesso - i).map((a) => <option key={a}>{a}</option>)}
        </select>
      </label>
    </div>
  )
}

const RELAZIONI: Record<string, string> = {
  PREQUEL: 'Prequel', SEQUEL: 'Seguito', PARENT: 'Serie principale', SIDE_STORY: 'Storia parallela', SPIN_OFF: 'Spin-off',
  SUMMARY: 'Riassunto', ALTERNATIVE: 'Versione alternativa', COMPILATION: 'Raccolta',
}
const ORDINE_RELAZIONI = Object.keys(RELAZIONI)

export function Scheda({ v, visioni, amici, chiudi, carica, apri, guarda: apriVideo, sulWeb, messaggio, impostazioni }: {
  v: Visione; visioni: Visione[]; amici: Amico[]; chiudi: () => void; carica: () => Promise<void>; apri: (id: number) => void
  guarda: (v: Visione, file: number, episodio: number, qui?: boolean) => void
  impostazioni: () => void
  sulWeb: (v: Visione, episodio: number) => void; messaggio: ReactNode
}) {
  const [scheda, setScheda] = useState<DatiScheda | null>(null)
  const [rinomina, setRinomina] = useState(false)
  const [archivia, setArchivia] = useState(false)
  const [nelBrowser, setNelBrowser] = useState(false)
  const guarda: typeof apriVideo = (x, file, ep, qui) => apriVideo(x, file, ep, qui || nelBrowser)
  const [episodio, setEpisodio] = useState(String(v.episodio))
  const [note, setNote] = useState(v.note)
  const [conferma, setConferma] = useState(false)
  const { errore, occupato, esegui } = useAzione(carica)
  const { anime } = v
  const altri = altro(anime)

  const ricarica = async () => setScheda(await chiama('GET', `/anime/${anime.id}`))
  useEffect(() => { void esegui(ricarica) }, [anime.id])
  // Mentre un file si sposta la scheda si tiene aggiornata.
  const sposta = scheda?.archivia.righe.some((r) => r.fase !== 'fatto' && !r.fermo) ?? false
  useEffect(() => {
    if (!sposta) return
    const t = setInterval(() => { if (!document.hidden) void ricarica().catch(() => {}) }, 5000)
    return () => { clearInterval(t); void carica() }
  }, [sposta, anime.id])
  // Uno spostamento può partire o tornare indietro anche fuori dalla scheda, per esempio dal messaggio con Annulla.
  const segue = scheda !== null && (scheda.archivia.auto || scheda.archivia.righe.length > 0)
  useEffect(() => { if (segue || scheda?.insieme) void ricarica().catch(() => {}) }, [visioni])
  useEffect(() => setEpisodio(String(v.episodio)), [v.episodio])

  const modifica = (m: Partial<Visione>) => esegui(() => chiama('PATCH', `/visioni/${v.id}`, m))
  const salvaEpisodio = async () => {
    const n = Number(episodio)
    if (episodio.trim() === '' || !Number.isInteger(n) || n < 0) return setEpisodio(String(v.episodio))
    if (n !== v.episodio) {
      const ok = await modifica({ episodio: n })
      if (!ok) setEpisodio(String(v.episodio))
    }
  }
  const avanza = (delta: 1 | -1) => esegui(() => chiama('POST', `/visioni/${v.id}/avanza`, { delta }))
  const nuovaVisione = async (rewatch: boolean) => {
    const r = await esegui(() => chiama<{ id: number }>('POST', `/anime/${anime.id}/visioni`, { rewatch }))
    if (r) apri(r.id)
  }
  const aggiungi = (r: { anilistId: number }) => esegui(async () => { await chiama('POST', '/anime', { anilistId: r.anilistId, stato: 'da_guardare' }); await ricarica() })
  const altre = visioni.filter((x) => x.anime_id === v.anime_id && x.id !== v.id)
  const relazioni = (scheda?.relazioni ?? []).filter((r) => r.tipo in RELAZIONI && !scheda?.serie.some((s) => s.anilistId === r.anilistId))
    .sort((a, b) => ORDINE_RELAZIONI.indexOf(a.tipo) - ORDINE_RELAZIONI.indexOf(b.tipo))

  return (
    <NelBrowser value={nelBrowser}><Finestra titolo={anime.titolo} chiudi={chiudi} laterale>
      <div className="intestazione">
        <img src={anime.copertina ?? undefined} alt="" />
        <div>
          <Romaji testo={anime.romaji} titolo={anime.titolo} />
          {anime.inglese && anime.inglese !== anime.titolo && <p>{anime.inglese}</p>}
          <p className="tenue">{infoAnime(anime)}</p>
          <p className="tenue">{anime.generi.join(', ')}</p>
          {!altri && <p>
            <a href={`https://anilist.co/anime/${anime.anilistId}`} target="_blank" rel="noreferrer">AniList<Icona nome="esterno" /></a>
            {anime.malId && <> · <a href={`https://myanimelist.net/anime/${anime.malId}`} target="_blank" rel="noreferrer">MyAnimeList<Icona nome="esterno" /></a></>}
          </p>}
          {altri && scheda?.tmdb && <p><a href={scheda.tmdb.url} target="_blank" rel="noreferrer">TMDB<Icona nome="esterno" /></a></p>}
        </div>
      </div>
      {errore}
      <Uscita v={v} occupato={occupato} visto={() => void avanza(1)} sulWeb={sulWeb} />

      {scheda?.sinossi && <Sinossi key={scheda.sinossi} testo={scheda.sinossi} inglese={scheda.sinossiInglese} />}
      {scheda && !altri && !scheda.chiaveTmdb && scheda.sinossiInglese && (
        <p className="tenue">Per avere sinossi ed episodi in italiano, <button className="collegamento" onClick={impostazioni}>aggiungi la chiave TMDB</button>.</p>
      )}

      {rinomina && <Rinomina animeId={anime.id} titolo={anime.titolo} chiudi={() => setRinomina(false)} carica={async () => { await Promise.all([carica(), ricarica()]) }} />}
      {archivia && <Archivia animeId={anime.id} titolo={anime.titolo} chiudi={() => setArchivia(false)} carica={async () => { await Promise.all([carica(), ricarica()]) }} />}
      {scheda && <Dove nelBrowser={setNelBrowser} archivia={() => setArchivia(true)}
        spostamento={(id, azione) => void esegui(async () => { await chiama('POST', `/spostamenti/${id}/${azione}`); await ricarica() })} rinomina={() => setRinomina(true)} v={v}
        collega={<CollegaFile key={anime.id} v={v} occupato={occupato} esegui={esegui} fatto={ricarica} />}
        scollega={(id) => void esegui(async () => { await chiama('PUT', `/file/${id}/anime`, { animeId: null, episodio: null }); await ricarica() })}
        scheda={scheda} occupato={occupato} guarda={guarda} sulWeb={sulWeb}
        apriCartella={(id) => esegui(() => chiama('POST', `/file/${id}/apri`, { come: 'cartella' }))}
        salva={async (url) => {
          const r = await esegui(async () => { const x = await chiama<{ dominio: string | null }>('PUT', `/anime/${anime.id}/link`, { url }); await ricarica(); return x })
          return r
        }}
        togli={(sito) => esegui(() => chiama('DELETE', `/anime/${anime.id}/link/${sito}`))} />}

      {scheda && altri && anime.formato === 'TV' && <Stagioni key={`s${v.id}`} v={v} scheda={scheda} guarda={guarda} />}
      {scheda && altri && <Versioni v={v} scheda={scheda} guarda={guarda} />}
      {scheda && !altri && scheda.episodi.length > 0 && <Episodi key={`e${v.id}`} v={v} scheda={scheda} guarda={guarda} />}

      <section>
        <h3>{v.rewatch ? 'Questo rewatch' : 'La tua visione'}</h3>
        <div className="campi">
          <label>Stato
            <select value={v.stato} onChange={(e) => modifica({ stato: e.target.value as Stato })}>
              {STATI.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
            </select>
          </label>
          {anime.stagioni ? <Punto v={v} occupato={occupato} vai={(n) => void modifica({ episodio: n })} /> : unico(anime) ? null : <div className="campo"><label htmlFor="episodio">Episodio{anime.episodi ? ` (di ${anime.episodi})` : ''}</label>
            <span className="contatore">
              <button aria-label="Un episodio indietro" disabled={occupato || v.episodio === 0} onClick={() => avanza(-1)}><Icona nome="meno" /></button>
              <input id="episodio" inputMode="numeric" value={episodio} onChange={(e) => setEpisodio(e.target.value)} onBlur={salvaEpisodio}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
              <button aria-label="Un episodio avanti" disabled={occupato || v.stato === 'completato'} onClick={() => avanza(1)}><Icona nome="piu" /></button>
            </span>
          </div>}
          <label>Voto
            <select value={v.voto ?? ''} onChange={(e) => modifica({ voto: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Nessuno</option>
              {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
          <MenuLingue key={`l${v.id}`} scelte={v.lingue} salva={async (lingue) => Boolean(await modifica({ lingue }))} />
        </div>
        {scheda && <LingueNeiFile v={v} tracce={scheda.tracce} occupato={occupato} aggiungi={(l) => void modifica({ lingue: [...v.lingue, ...l] })} />}
        {v.stato === 'completato' && <AnnoVisto v={v} occupato={occupato} salva={(anno) => esegui(() => chiama('PUT', '/statistiche/anno', { visioni: [v.id], anno }))} />}
        <fieldset>
          <legend>Con chi lo guardi</legend>
          {amici.length === 0 && <span className="tenue">Aggiungi i nomi dal pulsante Amici in alto.</span>}
          {amici.map((a) => (
            <label key={a.id} className="scelta">
              <input type="checkbox" checked={v.amici.includes(a.id)}
                onChange={(e) => modifica({ amici: e.target.checked ? [...v.amici, a.id] : v.amici.filter((x) => x !== a.id) })} />
              {a.nome}
            </label>
          ))}
        </fieldset>
        {scheda?.insieme && scheda.insieme.length > 0 && <AmiciInsieme anime={anime} amici={scheda.insieme} />}
        <label>Note
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== v.note && modifica({ note })} />
        </label>
        <p className="tenue">
          {[v.iniziata_il && `Iniziato il ${data(v.iniziata_il)}`, v.finita_il && `Finito il ${data(v.finita_il)}`,
            v.rewatch_precedenti > 0 && `Già rivisto ${v.rewatch_precedenti === 1 ? 'una volta' : `${v.rewatch_precedenti} volte`}`].filter(Boolean).join(' · ')}
        </p>
        <div className="azioni">
          <button disabled={occupato} onClick={() => nuovaVisione(true)}><Icona nome="ripeti" />Inizia un rewatch</button>
          <button disabled={occupato} onClick={() => nuovaVisione(false)}><Icona nome="amici" />Segui anche con altri</button>
        </div>
      </section>

      {scheda?.ospiti && <VisibileOspiti id={anime.id} ospiti={scheda.ospiti} occupato={occupato} esegui={esegui} cambiato={(ospiti) => setScheda((d) => d && { ...d, ospiti })} />}

      {altre.length > 0 && (
        <section>
          <h3>Altre visioni</h3>
          <ul className="righe">
            {altre.map((x) => (
              <li key={x.id}>
                <button className="collegamento" onClick={() => apri(x.id)}>
                  {x.rewatch ? 'Rewatch' : 'Visione'}: {nomeStato(x.stato)}{!unico(x.anime) && `, ep. ${x.episodio ? sigla(x.anime, x.episodio) : 0}`}
                  {x.amici.length > 0 && ` con ${x.amici.map((i) => amici.find((a) => a.id === i)?.nome).join(', ')}`}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {scheda && scheda.serie.length > 0 && (
        <section>
          <h3>Stagioni della serie</h3>
          <ol className="righe">
            {scheda.serie.map((r) => {
              const mia = visioni.find((x) => x.anime_id === r.animeId)
              return (
                <li key={r.anilistId} aria-current={r.animeId === anime.id || undefined}>
                  <span>
                    {mia && r.animeId !== anime.id ? <button className="collegamento" onClick={() => apri(mia.id)}>{r.titolo}</button> : <strong>{r.titolo}</strong>}
                    <Romaji testo={r.romaji} titolo={r.titolo} />
                    <small>{[r.animeId === anime.id && 'Questa scheda', r.stato_uscita === 'NOT_YET_RELEASED' && 'Non ancora uscito', infoBreve(r.formato, r.anno, r.episodi)].filter(Boolean).join(' · ')}</small>
                  </span>
                  {mia ? <span className={`stato ${mia.stato}`}>{nomeStato(mia.stato)}</span>
                    : <button disabled={occupato} aria-label={`Aggiungi ${r.titolo}`} onClick={() => aggiungi(r)}>Aggiungi</button>}
                </li>
              )
            })}
          </ol>
        </section>
      )}

      {relazioni.length > 0 && (
        <section>
          <h3>Altre opere collegate</h3>
          <ul className="righe">
            {relazioni.map((r) => {
              const mia = visioni.find((x) => x.anime.anilistId === r.anilistId)
              return (
                <li key={r.anilistId}>
                  <span>
                    {mia ? <button className="collegamento" onClick={() => apri(mia.id)}>{mia.anime.titolo}</button> : r.titolo}
                    <Romaji testo={mia?.anime.romaji ?? r.romaji} titolo={mia?.anime.titolo ?? r.titolo} />
                    <small>{[RELAZIONI[r.tipo], infoBreve(r.formato, r.anno, null)].filter(Boolean).join(' · ')}</small>
                  </span>
                  {mia ? <span className={`stato ${mia.stato}`}>{nomeStato(mia.stato)}</span>
                    : <button disabled={occupato} aria-label={`Aggiungi ${r.titolo}`} onClick={() => aggiungi(r)}>Aggiungi</button>}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {scheda && altri && <Modifica v={v} scheda={scheda} occupato={occupato} esegui={esegui} ricarica={ricarica} />}
      {scheda && !altri && <Correzioni v={v} scheda={scheda} occupato={occupato} esegui={esegui} ricarica={ricarica}
        invia={(cosa, corpo) => esegui(async () => {
          const r = await chiama<{ episodi?: number }>('PUT', `/anime/${anime.id}/${cosa}`, corpo)
          await ricarica()
          if (r.episodi === 0 && anime.formato !== 'MOVIE') throw new Error('Correzione salvata, ma su TMDB non ci sono episodi per questa stagione. Controlla il link.')
        })} />}


      <section className="azioni">
        {conferma
          ? <>
              <span>Eliminare {anime.titolo}? Avanzamento, voto e note andranno persi.</span>
              <button className="pericolo" onClick={async () => { if (await esegui(() => chiama('DELETE', `/visioni/${v.id}`))) chiudi() }}>Elimina</button>
              <button onClick={() => setConferma(false)}>Tieni</button>
            </>
          : <button onClick={() => setConferma(true)}><Icona nome="elimina" />Elimina dalla lista</button>}
      </section>
      {messaggio}
    </Finestra></NelBrowser>
  )
}

/** A che punto sono gli amici: il loro avanzamento non cambia il tuo. */
function AmiciInsieme({ anime, amici }: { anime: Visione['anime']; amici: NonNullable<DatiScheda['insieme']> }) {
  const dove = (a: (typeof amici)[number]) => unico(anime) ? (a.stato === 'completato' ? "l'ha visto" : 'deve ancora vederlo')
    : a.stato === 'completato' ? "l'ha finita" : a.episodio ? `è all'episodio ${sigla(anime, a.episodio)}` : 'non ha ancora iniziato'
  return (
    <div className="amici-insieme">
      <ul>{amici.map((a) => (
        <li key={a.amico}><span><strong>{a.nome}</strong> {dove(a)}{(a.stato === 'in_pausa' || a.stato === 'droppato') && `, ${nomeStato(a.stato).toLowerCase()}`}</span>
          {a.voto !== null && <span className="voto"><Icona nome="stella" piena /><span className="nascosto">Voto </span>{a.voto}</span>}</li>
      ))}</ul>
      <small>Quando vai avanti, chi è indietro ti segue.</small>
    </div>
  )
}

export function Sinossi({ testo, inglese }: { testo: string; inglese: boolean }) {
  const [aperta, setAperta] = useState(false)
  const lunga = testo.length > 320
  return (
    <section>
      <h3>Sinossi{inglese && ' (in inglese)'}</h3>
      <p className={`sinossi ${lunga && !aperta ? 'breve' : ''}`} lang={inglese ? 'en' : undefined}>{testo}</p>
      {lunga && <button className="collegamento" aria-expanded={aperta} onClick={() => setAperta(!aperta)}>{aperta ? 'Mostra meno' : 'Leggi tutto'}</button>}
    </section>
  )
}

/** Gli episodi di uno stesso file stanno in un riquadro solo: "65-66". */
function uniti(file: DatiScheda['file']) {
  const r: (DatiScheda['file'][number] & { fino: number })[] = []
  for (const f of file) {
    const u = r.at(-1)
    if (u && u.id === f.id && u.fino + 1 === f.episodio) u.fino = f.episodio
    else r.push({ ...f, fino: f.episodio })
  }
  return r
}

/** Nel browser si vedono solo i file del NAS: se l'episodio c'è in tutti e due i posti si prende quello. */
const sulNas = (scheda: DatiScheda, episodio: number) => scheda.file.find((f) => f.luogo === 'archivio' && f.episodio === episodio)

/** "Serie - 1x13R - Il riassunto.mp4" -> "Il riassunto" */
const titoloRiepilogo = (nome: string) => /\dR\s*-\s*(.+)\.\w+$/.exec(nome)?.[1] ?? 'Riepilogo'

function Episodi({ v, scheda, guarda }: { v: Visione; scheda: DatiScheda; guarda: (v: Visione, file: number, episodio: number) => void }) {
  const qui = useQui()
  const riepiloghi = (scheda.riepiloghi ?? []).filter((r) => !qui || r.luogo === 'archivio')
  const extra = (r: NonNullable<DatiScheda['riepiloghi']>[number]) => (
    <li key={`r${r.id}`} data-visto={r.episodio < v.episodio}>
      <span>{numeroEpisodio(dopo(r.episodio))}. {titoloRiepilogo(r.nome)}<small>Riepilogo o speciale, non conta come episodio</small></span>
      <button className="guarda" title="Guarda il riepilogo" aria-label={`Guarda ${titoloRiepilogo(r.nome)}`} onClick={() => guarda(v, r.id, dopo(r.episodio))}><Icona nome="play" piena /></button>
    </li>
  )
  const dopoDi = (n: number) => riepiloghi.filter((r) => r.episodio === n).map(extra)
  const prossimo = v.stato === 'completato' ? undefined : scheda.episodi.find((e) => e.numero === v.episodio + 1)
  const oggi = new Date().toISOString().slice(0, 10)
  const riga = (e: Episodio) => {
    const visto = e.numero <= v.episodio
    const file = qui ? sulNas(scheda, e.numero) : scheda.file.find((f) => f.episodio === e.numero)
    const info = [visto && 'Visto', file?.da && file.fino! > file.da && `Nello stesso file: ${tratto(file.da, file.fino)}`, e.data && (e.data > oggi ? `Esce il ${data(Date.parse(e.data))}` : data(Date.parse(e.data)))].filter(Boolean).join(' · ')
    const titolo = <>{e.numero}. {e.titolo ?? `Episodio ${e.numero}`}{info && <small>{info}</small>}</>
    return (
      <li key={e.numero} data-visto={visto}>
        {e.trama
          ? <details><summary>{titolo}</summary><p lang={e.inglese ? 'en' : undefined}>{e.trama}</p>{e.inglese > 0 && <small>Trama non ancora tradotta in italiano</small>}</details>
          : <span>{titolo}</span>}
        {file && <button className="guarda" title={`Guarda l'episodio ${e.numero}`} aria-label={`Guarda l'episodio ${e.numero}`} onClick={() => guarda(v, file.id, e.numero)}><Icona nome="play" piena /></button>}
      </li>
    )
  }
  return (
    <section>
      <h3>Episodi</h3>
      {prossimo && <ul className="righe episodi" aria-label="Prossimo episodio">{riga(prossimo)}</ul>}
      <details>
        <summary>Tutti gli episodi ({scheda.episodi.length})</summary>
        <ol className="righe episodi scorrevole">{dopoDi(0)}{scheda.episodi.flatMap((e) => [riga(e), ...dopoDi(e.numero)])}</ol>
      </details>
    </section>
  )
}

function Correzioni({ v, scheda, occupato, invia, esegui, ricarica }: {
  v: Visione; scheda: DatiScheda; occupato: boolean; invia: (cosa: 'titolo' | 'sinossi' | 'tmdb', corpo: object) => void
  esegui: <T>(fn: () => Promise<T>) => Promise<T | undefined>; ricarica: () => Promise<void>
}) {
  const campo = (e: FormEvent<HTMLFormElement>, nome: string) => {
    e.preventDefault()
    return String(new FormData(e.currentTarget).get(nome) ?? '').trim()
  }
  const { tmdb } = scheda
  return (
    <details>
      <summary>Correggi titolo, sinossi o episodi</summary>
      <div className="correzioni">
        <p className="tenue">Se svuoti un campo e salvi, torna il valore automatico.</p>
        <form className="riga" onSubmit={(e) => invia('titolo', { titolo: campo(e, 'titolo') })}>
          <label>Titolo
            <input key={v.anime.titolo} name="titolo" defaultValue={v.anime.titolo} maxLength={300} />
          </label>
          <button disabled={occupato}>Salva titolo</button>
        </form>
        <form onSubmit={(e) => invia('sinossi', { testo: campo(e, 'testo') })}>
          <label>Sinossi
            <textarea key={scheda.sinossi} name="testo" rows={5} defaultValue={scheda.sinossiInglese ? '' : scheda.sinossi ?? ''} maxLength={10000} />
          </label>
          <button disabled={occupato}>Salva sinossi</button>
        </form>
        <TitoliEpisodi animeId={v.anime.id} incollati={scheda.incollati} occupato={occupato} esegui={esegui} fatto={ricarica} />
        {scheda.chiaveTmdb && (
          <form key={`${tmdb?.url}${tmdb?.primo}`} onSubmit={(e) => {
            const url = campo(e, 'url')
            const primo = Number(new FormData(e.currentTarget).get('primo'))
            invia('tmdb', { url, primo: primo > 0 ? primo : null })
          }}>
            <label>Pagina della stagione su TMDB
              <input name="url" type="url" placeholder="https://www.themoviedb.org/tv/…/season/1" defaultValue={tmdb?.url} />
            </label>
            <label>L'episodio 1 corrisponde all'episodio numero
              <input name="primo" type="number" min="1" max="5000" defaultValue={tmdb?.primo ?? ''} placeholder="Automatico, in base alla data di uscita" />
            </label>
            <button disabled={occupato}>Salva e scarica gli episodi</button>
            {tmdb && <small>{tmdb.manuale ? 'Corretto a mano.' : 'Abbinamento automatico.'} <a href={tmdb.url} target="_blank" rel="noreferrer">Apri su TMDB<Icona nome="esterno" /></a></small>}
          </form>
        )}
      </div>
    </details>
  )
}

function Dove({ nelBrowser, v, scheda, occupato, rinomina, guarda, sulWeb, apriCartella, salva, togli, collega, scollega, archivia, spostamento }: {
  archivia: () => void; spostamento: (id: number, azione: 'annulla' | 'riprova' | 'lascia') => void
  nelBrowser: (si: boolean) => void
  collega: ReactNode; scollega: (file: number) => void
  v: Visione; scheda: DatiScheda; occupato: boolean; rinomina: () => void
  guarda: (v: Visione, file: number, episodio: number, qui?: boolean) => void
  sulWeb: (v: Visione, episodio: number) => void
  apriCartella: (id: number) => void
  salva: (url: string) => Promise<{ dominio: string | null } | undefined>
  togli: (sito: string) => void
}) {
  const schermo = useSchermo()
  const qui = schermo === 'qui'
  const web = useQui()
  // Senza la scelta, a serie finita non c'è un prossimo episodio e resterebbe solo VLC.
  const sceglie = schermo === 'vlc' && [...scheda.file, ...(scheda.versioni ?? []), ...(scheda.riepiloghi ?? [])].some((f) => f.luogo === 'archivio')
  const altri = altro(v.anime)
  const prossimo = v.prossimo && nomeEpisodi(v.anime, v.episodio + 1, v.prossimo.fino)
  const [url, setUrl] = useState('')
  const [nota, setNota] = useState('')
  const invia = async (e: FormEvent) => {
    e.preventDefault()
    if (!url.trim()) return
    const r = await salva(url)
    if (!r) return
    setUrl('')
    setNota(r.dominio ? `Link salvato. Da ora tutti i link di questo sito usano ${r.dominio}.` : 'Link salvato.')
  }
  const mancanti = scheda.siti.filter((s) => !v.link.some((l) => l.sito === s.id))
  return (
    <section>
      <h3>Dove guardarlo</h3>
      {v.prossimo && web && !v.prossimo.nas && <p className="tenue">{altri ? 'Il prossimo video' : `L'episodio ${v.episodio + 1}`} è solo sul PC di casa: per vederlo {TELEFONO ? 'dal telefono' : 'nel browser'} spostalo sul NAS.</p>}
      {v.prossimo && (!web || v.prossimo.nas) && (<div className="azioni">
        <button className="primario" onClick={() => guarda(v, v.prossimo!.id, v.episodio + 1)}>
          <Icona nome="play" piena />{v.ripresa ? `Riprendi ${prossimo} da ${orologio(v.ripresa.secondi)}` : `Guarda ${prossimo}`}
        </button>
        {!web && schermo === 'vlc' && v.prossimo.nas && <button onClick={() => guarda(v, v.prossimo!.nas!, v.episodio + 1, true)}>Guarda nel browser</button>}
      </div>)}
      {scheda.luoghi.length === 0 && <p className="tenue">Nessun file collegato. {altri ? 'I file si collegano dal pulsante Abbina i file, nella sezione Altri video.' : 'Le serie intere si collegano dal pulsante File in alto, un singolo file da qui.'}</p>}
      <ul className="righe">
        {scheda.luoghi.map((l) => (
          <li key={l.luogo} className={l.cartelle.length ? 'con-cartelle' : undefined}>
            <span>{nomeLuogo[l.luogo]}{!unico(v.anime) && <small>{altri ? `Episodi: ${l.episodi}` : `Ep. ${l.episodi}`}</small>}{l.assenti && <small className="errore">Episodi mancanti in archivio: {l.assenti}</small>}</span>
            {qui ? null : l.cartelle.length === 0
              ? <button disabled={occupato} onClick={() => apriCartella(l.primo)}><Icona nome="cartella" />Apri cartella</button>
              : (
                <ul className="cartelle" aria-label={`Cartelle in ${nomeLuogo[l.luogo]}`}>
                  {l.cartelle.map((c) => (
                    <li key={c.primo}>
                      <button disabled={occupato} onClick={() => apriCartella(c.primo)} aria-label={`Apri cartella ${c.nome}, episodi ${c.episodi}`}>
                        <Icona nome="cartella" /><span>{c.nome}{c.dentro && <small>in {c.dentro}</small>}</span>{!unico(v.anime) && <small>{altri ? '' : 'Ep. '}{c.episodi}</small>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </li>
        ))}
        {v.link.map((l) => (
          <li key={l.sito}>
            <span><a onClick={() => sulWeb(v, v.episodio + 1)} href={l.url} target="_blank" rel="noreferrer">{l.nome}<Icona nome="esterno" /></a></span>
            <button disabled={occupato} onClick={() => togli(l.sito)} aria-label={`Togli il link di ${l.nome}`}>Togli</button>
          </li>
        ))}
      </ul>
      <Problemi v={v} righe={scheda.problemi ?? []} />
      {scheda.soloLettura && <p className="tenue">Questi file sono in sola lettura: l'app li apre, ma non li rinomina e non li sposta.</p>}
      {sceglie && (
        <div className="apri-in" role="group" aria-label="Dove aprire i video">
          <span>Apri i video</span>
          <button aria-pressed={!web} onClick={() => nelBrowser(false)}>In VLC</button>
          <button aria-pressed={web} onClick={() => nelBrowser(true)}>Nel browser</button>
        </div>
      )}
      {!altri && scheda.file.length > 0 && (
        <details>
          <summary>Scegli un episodio ({new Set(scheda.file.map((f) => f.id)).size} file)</summary>
          {scheda.luoghi.map((l) => (
            <div key={l.luogo} className="episodi-file" role="group" aria-label={`Episodi in ${nomeLuogo[l.luogo]}`}>
              {scheda.luoghi.length > 1 && <p>{nomeLuogo[l.luogo]}</p>}
              {l.mancano.length > 0 && <p className="errore">In rosso e barrati gli episodi mancanti in archivio</p>}
              {[...uniti(scheda.file.filter((f) => f.luogo === l.luogo)), ...l.mancano.map((episodio) => ({ id: null, nome: '', episodio, fino: episodio })),
                ...(scheda.riepiloghi ?? []).filter((f) => f.luogo === l.luogo).map((f) => ({ ...f, episodio: dopo(f.episodio), fino: dopo(f.episodio) }))]
                .sort((a, b) => a.episodio - b.episodio).map((f) => f.id === null ? (
                <button key={`m${f.episodio}`} disabled className="assente" title="Mancante in archivio"
                  aria-label={`Episodio ${f.episodio}, mancante in archivio`}>{f.episodio}</button>
              ) : (
                <button key={f.id} title={f.nome} aria-label={`Guarda ${nomeEpisodi(v.anime, f.episodio, f.fino)}${f.fino <= v.episodio ? ', già visto' : ''}`}
                  data-visto={f.fino <= v.episodio} style={f.fino > f.episodio ? { gridColumn: `span ${Math.min(4, f.fino - f.episodio + 1)}` } : undefined}
                  onClick={() => { const e = f.fino > f.episodio && v.episodio >= f.episodio && v.episodio < f.fino ? v.episodio + 1 : f.episodio; guarda(v, (web && sulNas(scheda, e)?.id) || f.id, e) }}>{tratto(f.episodio, f.fino)}</button>
              ))}
            </div>
          ))}
        </details>
      )}
      {!scheda.soloLettura && (scheda.file.length > 0 || scheda.archivia.auto) && (
        <div className="azioni">
          {scheda.file.length > 0 && !unico(v.anime) && <button onClick={rinomina}><Icona nome="matita" />Rinomina i file</button>}
          {(scheda.archivia.auto || scheda.file.some((f) => f.luogo === 'locale')) && <button onClick={archivia}><Icona nome="cartella" />Sposta sul NAS…</button>}
        </div>
      )}
      {scheda.archivia.auto && <p className="tenue">Gli episodi visti in VLC si spostano sul NAS da soli.</p>}
      <Spostamenti archivia={scheda.archivia} occupato={occupato} agisci={spostamento} />
      {!altri && scheda.singoli.length > 0 && (
        <ul className="righe">{scheda.singoli.map((f) => (
          <li key={f.id}><span>{f.nome}<small>Collegato da solo, ep. {f.episodio}</small></span>
            <button disabled={occupato} onClick={() => scollega(f.id)} aria-label={`Scollega ${f.nome}`}>Scollega</button></li>
        ))}</ul>
      )}
      {(!altri || unico(v.anime)) && collega}
      {!altri && <form className="riga" onSubmit={invia}>
        <label>Link alla pagina dell'anime
          <input type="url" inputMode="url" placeholder="https://" value={url} onChange={(e) => { setUrl(e.target.value); setNota('') }} />
        </label>
        <button disabled={occupato || !url.trim()}>Salva link</button>
      </form>}
      {nota && <p className="riuscito" role="status">{nota}</p>}
      {!altri && mancanti.length > 0 && (
        <p className="tenue">Cerca su {mancanti.map((s, i) => (
          <span key={s.id}>{i > 0 && ', '}<a href={s.cerca + encodeURIComponent(v.anime.originale)} target="_blank" rel="noreferrer">{s.nome}<Icona nome="esterno" /></a></span>
        ))}</p>
      )}
    </section>
  )
}

const ESITI = { chiuso: ['Non si apre', 'Non si aprono'], muto: ['Senza audio', 'Senza audio'], forse: ['Dipende dal dispositivo', 'Dipendono dal dispositivo'] } as const

/** Le cartelle da passare a VideoOptimizer: la parte comune si scrive una volta sola. */
function doveSono(cartelle: string[]): string {
  const pezzi = cartelle.map((c) => (c === '.' ? ['Cartella principale'] : c.split(/[\\/]/)))
  let comune = 0
  while (pezzi.length > 1 && pezzi.every((p) => p.length > comune + 1 && p[comune] === pezzi[0][comune])) comune++
  const resto = pezzi.map((p) => p.slice(comune).join(' › ')).join(', ')
  return comune ? `${pezzi[0].slice(0, comune).join(' › ')}: ${resto}` : resto
}

/** File sul NAS da convertire: finché restano così, gli ospiti e il telefono non li vedono bene. */
function Problemi({ v, righe }: { v: Visione; righe: NonNullable<DatiScheda['problemi']> }) {
  if (!righe.length) return null
  const tanti = righe.reduce((n, r) => n + r.quanti, 0) > 8
  const elenco = (
    <ul className="righe">{righe.map((r) => (
      <li key={`${r.esito}${r.motivo}`}><span>{ESITI[r.esito][r.quanti > 1 ? 1 : 0]}{!unico(v.anime) && `: ${r.episodi.startsWith('stagion') ? '' : r.quanti === 1 ? 'episodio ' : 'episodi '}${r.episodi}`}
        <small>{r.motivo}</small><small>{doveSono(r.cartelle)}</small></span></li>
    ))}</ul>
  )
  return (
    <div className="problemi">
      <p><b className="manca" aria-hidden="true">!</b><strong>Da convertire per il browser</strong></p>
      {tanti && righe.length > 2 ? <details><summary>Mostra gli episodi</summary>{elenco}</details> : elenco}
      <p className="tenue">In VLC si {unico(v.anime) ? 'vede' : 'vedono'} comunque. Dopo la conversione rileggi le cartelle: l'avviso sparisce da solo.</p>
    </div>
  )
}

export function Aggiungi({ visioni, chiudi, carica, apri }: {
  visioni: Visione[]; chiudi: () => void; carica: () => Promise<void>; apri: (id: number) => void
}) {
  const [testo, setTesto] = useState('')
  const [stato, setStato] = useState<Stato>('da_guardare')
  const [trovati, setTrovati] = useState<Trovato[] | null>(null)
  const { errore, occupato, esegui } = useAzione(carica)
  const cerca = (e: FormEvent) => {
    e.preventDefault()
    if (testo.trim()) void esegui(async () => setTrovati(await chiama('GET', `/cerca?q=${encodeURIComponent(testo.trim())}`)))
  }
  return (
    <Finestra titolo="Aggiungi anime" chiudi={chiudi}>
      <form className="riga" onSubmit={cerca}>
        <label>Titolo giapponese o inglese
          <input type="search" data-fuoco value={testo} onChange={(e) => setTesto(e.target.value)} />
        </label>
        <button className="primario" disabled={occupato}>Cerca</button>
      </form>
      <label className="in-linea">Aggiungi come
        <select value={stato} onChange={(e) => setStato(e.target.value as Stato)}>
          {STATI.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
        </select>
      </label>
      {errore}
      {trovati?.length === 0 && <p>Nessun risultato su AniList. Prova con il titolo originale.</p>}
      <ul className="righe trovati">
        {trovati?.map((t) => {
          const mia = visioni.find((v) => v.anime.anilistId === t.id)
          return (
            <li key={t.id}>
              <img src={t.coverImage?.large ?? undefined} alt="" />
              <span>{t.title.english ?? t.title.romaji}<Romaji testo={t.title.romaji} titolo={t.title.english ?? t.title.romaji} /><small>{infoBreve(t.format, t.seasonYear, t.episodes)}</small></span>
              {mia ? <button onClick={() => apri(mia.id)}>Già in lista</button>
                : <button disabled={occupato} onClick={() => esegui(() => chiama('POST', '/anime', { anilistId: t.id, stato }))}>Aggiungi</button>}
            </li>
          )
        })}
      </ul>
    </Finestra>
  )
}
