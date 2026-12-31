import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  STATI, altro, chiama, data, infoAnime, infoBreve, sigla, unico, nomeLuogo, nomeStato, orologio, type Amico, type DaGuardare, type DatiScheda, type Episodio, type Stato, type Trovato, type Visione,
  dopo, numeroEpisodio, tratto, nomeProssimo, numeroProssimo, type Speciale } from './api.ts'
import { Modifica, Punto, Stagioni, Versioni } from './Altri.tsx'
import { TitoliEpisodi } from './TitoliEpisodi.tsx'
import { CollegaFile } from './FileSingoli.tsx'
import { Rinomina } from './Rinomina.tsx'
import { RinominaVideo } from './RinominaVideo.tsx'
import { Archivia, Spostamenti } from './Archivia.tsx'
import { Uscita } from './Novita.tsx'
import { APunto, Pezzo } from './Pezzo.tsx'
import { fileEpisodio, percheNo, puoInVlc, fileSpeciale, nomeSpeciale } from './guarda.ts'
import { useSchermo } from './schermo.ts'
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

/** Apre un episodio: nel browser oppure, di riserva, in VLC. */
export type Apre = (v: Visione, file: DaGuardare, episodio: number) => void

export function Scheda({ v, visioni, amici, chiudi, carica, apri, guarda, inVlc, sulWeb, messaggio, impostazioni }: {
  v: Visione; visioni: Visione[]; amici: Amico[]; chiudi: () => void; carica: () => Promise<void>; apri: (id: number) => void
  guarda: Apre; inVlc: Apre
  impostazioni: () => void
  sulWeb: (v: Visione, episodio: number) => void; messaggio: ReactNode
}) {
  const [scheda, setScheda] = useState<DatiScheda | null>(null)
  const [rinomina, setRinomina] = useState(false)
  const [rinominaVideo, setRinominaVideo] = useState(false)
  const [archivia, setArchivia] = useState(false)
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
  const avanza = (delta: 1 | -1, episodio = false) => esegui(() => chiama('POST', `/visioni/${v.id}/avanza`, { delta, ...(episodio && { episodio }) }))
  const segna = (s: Speciale, visto: boolean) => void esegui(() => chiama('POST', `/visioni/${v.id}/speciale`, { speciale: s.id, visto }))
  const nuovaVisione = async (rewatch: boolean) => {
    const r = await esegui(() => chiama<{ id: number }>('POST', `/anime/${anime.id}/visioni`, { rewatch }))
    if (r) apri(r.id)
  }
  const aggiungi = (r: { anilistId: number }) => esegui(async () => { await chiama('POST', '/anime', { anilistId: r.anilistId, stato: 'da_guardare' }); await ricarica() })
  const altre = visioni.filter((x) => x.anime_id === v.anime_id && x.id !== v.id)
  const relazioni = (scheda?.relazioni ?? []).filter((r) => r.tipo in RELAZIONI && !scheda?.serie.some((s) => s.anilistId === r.anilistId))
    .sort((a, b) => ORDINE_RELAZIONI.indexOf(a.tipo) - ORDINE_RELAZIONI.indexOf(b.tipo))

  const nonAggiunte = (scheda?.serie ?? []).filter((r) => !visioni.some((x) => x.anime_id === r.animeId)).length + relazioni.filter((r) => !visioni.some((x) => x.anime.anilistId === r.anilistId)).length

  return (
    <Finestra titolo={anime.titolo} chiudi={chiudi} laterale>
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
          {!altri && scheda && <div className="siti" role="group" aria-label="Cerca sui siti">{scheda.siti.map((s) => (
            <a key={s.id} href={s.cerca + encodeURIComponent(anime.originale)} target="_blank" rel="noreferrer" title={`Cerca su ${s.nome}`} aria-label={`Cerca su ${s.nome}`}><img src={`/siti/${s.id}.png`} alt="" width="28" height="28" /></a>
          ))}</div>}
          {altri && scheda?.tmdb && <p><a href={scheda.tmdb.url} target="_blank" rel="noreferrer">TMDB<Icona nome="esterno" /></a></p>}
        </div>
      </div>
      {errore}
      <APunto anime={anime} episodio={v.episodio} stato={v.stato} ripresa={v.ripresa} />
      <Principale v={v} guarda={guarda} inVlc={inVlc} sposta={scheda && !scheda.soloLettura && scheda.file.some((f) => f.luogo === 'locale') ? () => setArchivia(true) : null} />
      <Uscita v={v} occupato={occupato} visto={() => void avanza(1, true)} sulWeb={sulWeb} />
      {rinominaVideo && <RinominaVideo animeId={anime.id} titolo={anime.titolo} chiudi={() => setRinominaVideo(false)} carica={async () => { await Promise.all([carica(), ricarica()]) }} />}
      {rinomina && <Rinomina animeId={anime.id} titolo={anime.titolo} chiudi={() => setRinomina(false)} carica={async () => { await Promise.all([carica(), ricarica()]) }} />}
      {archivia && <Archivia animeId={anime.id} titolo={anime.titolo} chiudi={() => setArchivia(false)} carica={async () => { await Promise.all([carica(), ricarica()]) }} />}

      <section aria-label={v.rewatch ? 'Questo rewatch' : 'La tua visione'}>
        {v.rewatch ? <h3>Questo rewatch</h3> : null}
        <div className="campi">
          <label>Stato
            <select value={v.stato} onChange={(e) => modifica({ stato: e.target.value as Stato })}>
              {STATI.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
            </select>
          </label>
          {anime.stagioni ? <Punto v={v} occupato={occupato} vai={(n) => void modifica({ episodio: n })} /> : unico(anime) ? null : <div className="campo"><label htmlFor="episodio">Episodio{anime.episodi ? ` (di ${anime.episodi})` : ''}</label>
            <span className="contatore">
              <button aria-label="Un episodio indietro" disabled={occupato || (v.episodio === 0 && !Object.values(v.speciali ?? {}).some((s) => s.visto))} onClick={() => avanza(-1)}><Icona nome="meno" /></button>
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
        <label>Note
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== v.note && modifica({ note })} />
        </label>
      </section>

      {scheda && altri && anime.formato === 'TV' && <Stagioni key={`s${v.id}`} v={v} scheda={scheda} guarda={guarda} segna={segna} occupato={occupato} />}
      {scheda && altri && <Versioni v={v} scheda={scheda} guarda={guarda} />}
      {scheda && !altri && <Episodi key={`e${v.id}`} v={v} scheda={scheda} guarda={guarda} segna={segna} occupato={occupato} />}
      {scheda && (scheda.sinossi || !altri && !scheda.chiaveTmdb) && (
        <Pezzo titolo="Trama" stato={scheda.sinossi && scheda.sinossiInglese ? 'In inglese' : undefined}>
          {scheda.sinossi && <p className="sinossi" lang={scheda.sinossiInglese ? 'en' : undefined}>{scheda.sinossi}</p>}
          {!altri && !scheda.chiaveTmdb && <p className="tenue">Per avere sinossi ed episodi in italiano, <button className="collegamento" onClick={impostazioni}>aggiungi la chiave TMDB</button>.</p>}
        </Pezzo>
      )}
      <Pezzo titolo="Con chi e rewatch" stato={[v.amici.length ? `Con ${v.amici.map((i) => amici.find((a) => a.id === i)?.nome).filter(Boolean).join(', ')}` : 'Da solo', v.rewatch_precedenti > 0 && `già rivisto ${v.rewatch_precedenti === 1 ? 'una volta' : `${v.rewatch_precedenti} volte`}`, altre.length > 0 && (altre.length === 1 ? "un'altra visione" : `altre ${altre.length} visioni`)].filter(Boolean).join(' · ')}>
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
        {(v.iniziata_il || v.finita_il) && <p className="tenue">{[v.iniziata_il && `Iniziato il ${data(v.iniziata_il)}`, v.finita_il && `Finito il ${data(v.finita_il)}`].filter(Boolean).join(' · ')}</p>}
        {altre.length > 0 && <>
          <h4>Altre visioni</h4>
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
        </>}
        <div className="azioni">
          <button disabled={occupato} onClick={() => nuovaVisione(true)}><Icona nome="ripeti" />Inizia un rewatch</button>
          <button disabled={occupato} onClick={() => nuovaVisione(false)}><Icona nome="amici" />Segui anche con altri</button>
        </div>
      </Pezzo>
      {scheda && <ParteFile v={v} scheda={scheda} occupato={occupato} rinomina={() => setRinomina(true)} rinominaVideo={() => setRinominaVideo(true)} archivia={() => setArchivia(true)}
        spostamento={(id, azione) => void esegui(async () => { await chiama('POST', `/spostamenti/${id}/${azione}`); await ricarica() })}
        collega={<CollegaFile key={anime.id} v={v} occupato={occupato} esegui={esegui} fatto={ricarica} />}
        scollega={(id) => void esegui(async () => { await chiama('PUT', `/file/${id}/anime`, { animeId: null, episodio: null }); await ricarica() })}
        apriCartella={(id) => esegui(() => chiama('POST', `/file/${id}/apri`, { come: 'cartella' }))} />}

      {scheda && scheda.serie.length + relazioni.length > 0 && <Pezzo titolo="Stagioni e opere collegate" stato={nonAggiunte === 0 ? 'Tutte nella tua lista' : nonAggiunte === 1 ? '1 non ancora aggiunta' : `${nonAggiunte} non ancora aggiunte`}>
      {scheda && scheda.serie.length > 0 && (
        <>
          <h4>Stagioni della serie</h4>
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
        </>
      )}

      {relazioni.length > 0 && (
        <>
          <h4>Altre opere collegate</h4>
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
        </>
      )}
      </Pezzo>}
      <Pezzo titolo="Altro" stato={scheda?.ospiti ? 'Ospiti, correzioni, elimina' : 'Correzioni, elimina'}>
      {scheda?.ospiti && <VisibileOspiti id={anime.id} ospiti={scheda.ospiti} occupato={occupato} esegui={esegui} cambiato={(ospiti) => setScheda((d) => d && { ...d, ospiti })} />}
      {scheda && altri && <Modifica v={v} scheda={scheda} occupato={occupato} esegui={esegui} ricarica={ricarica} />}
      {scheda && !altri && <Correzioni v={v} scheda={scheda} occupato={occupato} esegui={esegui} ricarica={ricarica}
        invia={(cosa, corpo) => esegui(async () => {
          const r = await chiama<{ episodi?: number }>('PUT', `/anime/${anime.id}/${cosa}`, corpo)
          await ricarica()
          if (r.episodi === 0 && anime.formato !== 'MOVIE') throw new Error('Correzione salvata, ma su TMDB non ci sono episodi per questa stagione. Controlla il link.')
        })} />}
      <div className="azioni">
        {conferma
          ? <>
              <span>Eliminare {anime.titolo}? Avanzamento, voto e note andranno persi.</span>
              <button className="pericolo" onClick={async () => { if (await esegui(() => chiama('DELETE', `/visioni/${v.id}`))) chiudi() }}>Elimina</button>
              <button onClick={() => setConferma(false)}>Tieni</button>
            </>
          : <button onClick={() => setConferma(true)}><Icona nome="elimina" />Elimina dalla lista</button>}
      </div>
      </Pezzo>
      {messaggio}
    </Finestra>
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

/** Riga di uno speciale: si guarda, si riprende e si segna come un episodio. */
export function RigaSpeciale({ v, r, prima, guarda, segna, occupato }: {
  v: Visione; r: NonNullable<DatiScheda['riepiloghi']>[number]; prima?: string; guarda: Apre; segna: (s: Speciale, visto: boolean) => void; occupato: boolean
}) {
  const f = fileSpeciale(r), nome = nomeSpeciale(r)
  const p = r.chiave === undefined ? undefined : v.speciali?.[r.chiave]
  const prossimo = v.prossimo?.speciale?.chiave === r.chiave && r.chiave !== undefined
  const info = ['Speciale', p?.visto ? 'visto' : p?.durata ? `interrotto a ${orologio(p.secondi)}` : prossimo && 'prossimo', f.nas === null && 'solo sul PC', f.nas !== null && f.web === false && 'si apre solo in VLC'].filter(Boolean).join(' · ')
  return (
    <li data-visto={p?.visto ?? false} data-prossimo={prossimo || undefined}>
      <span>{prima}{nome}<small>{info}</small></span>
      {f.speciale && v.speciali && <button className="segna" aria-pressed={p?.visto ?? false} disabled={occupato} title={p?.visto ? 'Togli visto' : 'Segna visto'} aria-label={`Visto: speciale ${nome}`} onClick={() => segna(f.speciale!, !p?.visto)}><Icona nome="spunta" /></button>}
      <button className="guarda" title={`Guarda ${nome}`} aria-label={`Guarda lo speciale ${nome}`} onClick={() => guarda(v, f, dopo(r.episodio))}><Icona nome="play" piena /></button>
    </li>
  )
}

function Episodi({ v, scheda, guarda, segna, occupato }: { v: Visione; scheda: DatiScheda; guarda: Apre; segna: (s: Speciale, visto: boolean) => void; occupato: boolean }) {
  const qui = useSchermo() === 'qui'
  const riepiloghi = (scheda.riepiloghi ?? []).filter((r) => !qui || r.luogo === 'archivio')
  const mancano = new Set(scheda.luoghi.flatMap((l) => l.mancano))
  const testi = new Map(scheda.episodi.map((e) => [e.numero, e]))
  // Anche gli episodi di cui si ha solo il file, o che mancano: l'elenco è uno solo.
  const numeri = [...new Set([...testi.keys(), ...scheda.file.map((f) => f.episodio), ...mancano])].sort((a, b) => a - b)
  if (!numeri.length && !riepiloghi.length) return null
  const extra = (r: NonNullable<DatiScheda['riepiloghi']>[number]) => (
    <RigaSpeciale key={`r${r.id}`} v={v} r={r} prima={`${numeroEpisodio(dopo(r.episodio))}. `} guarda={guarda} segna={segna} occupato={occupato} />
  )
  const prossimo = v.stato === 'completato' || v.prossimo?.speciale ? null : v.episodio + 1
  const oggi = new Date().toISOString().slice(0, 10)
  const riga = (n: number) => {
    const e: Partial<Episodio> = testi.get(n) ?? {}
    const visto = n <= v.episodio
    const file = fileEpisodio(scheda, n)
    const suo = scheda.file.find((f) => f.episodio === n)
    const info = [visto ? 'Visto' : n === prossimo && 'Prossimo', mancano.has(n) && 'Manca il file', file && file.nas === null && 'Solo sul PC', suo?.da && suo.fino! > suo.da && `Nello stesso file: ${tratto(suo.da, suo.fino)}`,
      e.data && (e.data > oggi ? `Esce il ${data(Date.parse(e.data))}` : data(Date.parse(e.data)))].filter(Boolean).join(' · ')
    const titolo = <>{e.titolo ? `${n}. ${e.titolo}` : `Episodio ${n}`}{info && <small className={mancano.has(n) ? 'errore' : undefined}>{info}</small>}</>
    return (
      <li key={n} data-visto={visto} data-prossimo={n === prossimo || undefined}>
        {e.trama
          ? <details><summary>{titolo}</summary><p lang={e.inglese ? 'en' : undefined}>{e.trama}</p>{Boolean(e.inglese) && <small>Trama non ancora tradotta in italiano</small>}</details>
          : <span>{titolo}</span>}
        {file && puoInVlc(file, qui ? 'qui' : null) && <button className="guarda" title={`Guarda l'episodio ${n}`} aria-label={`Guarda l'episodio ${n}`} onClick={() => guarda(v, file, n)}><Icona nome="play" piena /></button>}
      </li>
    )
  }
  const dopoDi = (n: number) => riepiloghi.filter((r) => r.episodio === n).map(extra)
  const primi = new Set([0, ...numeri])
  const seguito = v.prossimo?.speciale ? `il prossimo è ${nomeProssimo(v)}` : prossimo !== null && numeri.includes(prossimo) ? `il prossimo è il ${prossimo}${testi.get(prossimo)?.titolo ? `, ${testi.get(prossimo)!.titolo}` : ''}` : ''
  return (
    <Pezzo titolo="Episodi" stato={[v.stato === 'completato' ? 'Tutti visti' : v.episodio === 1 ? '1 visto' : v.episodio ? `${v.episodio} visti` : 'Nessuno visto', seguito].filter(Boolean).join(', ')}>
      <ol className="righe episodi scorrevole">{dopoDi(0)}{numeri.flatMap((n) => [riga(n), ...dopoDi(n)])}{riepiloghi.filter((r) => !primi.has(r.episodio)).map(extra)}</ol>
    </Pezzo>
  )
}

/** Il pulsante per andare avanti: nel browser. VLC è di riserva, e passa davanti solo quando il browser non basta. */
function Principale({ v, guarda, inVlc, sposta }: { v: Visione; guarda: Apre; inVlc: Apre; sposta: (() => void) | null }) {
  const schermo = useSchermo()
  const p = v.prossimo
  if (!p) return null
  const ep = numeroProssimo(v)
  const quale = nomeProssimo(v)
  const testo = v.ripresa ? `Riprendi ${quale} da ${orologio(v.ripresa.secondi)}` : `Guarda ${quale}`
  const perche = percheNo(v.anime, p, ep)
  const vlc = puoInVlc(p, schermo)
  return (
    <>
      {perche && <p className="nota-guarda">{perche}{vlc ? ` Aprilo con VLC${p.nas === null && sposta ? ' o spostalo sul NAS' : ''}.` : ' Spostalo sul NAS per vederlo da qui.'}</p>}
      <div className="guarda-riga">
        {!perche ? <button className="primario" onClick={() => guarda(v, p, ep)}><Icona nome="play" piena />{testo}</button>
          : vlc && <button className="primario" onClick={() => inVlc(v, p, ep)}><Icona nome="play" piena />{testo} in VLC</button>}
        {!perche && <button onClick={() => inVlc(v, p, ep)}>Apri in VLC</button>}
        {p.nas === null && sposta && <button onClick={sposta}><Icona nome="cartella" />Sposta sul NAS…</button>}
      </div>
    </>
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

/** Tutto ciò che riguarda i file, in un posto solo. Da chiuso dice dove sono e se c'è qualcosa da sistemare. */
function ParteFile({ v, scheda, occupato, rinomina, rinominaVideo, apriCartella, collega, scollega, archivia, spostamento }: {
  v: Visione; scheda: DatiScheda; occupato: boolean; rinomina: () => void; rinominaVideo: () => void; archivia: () => void
  spostamento: (id: number, azione: 'annulla' | 'riprova' | 'lascia') => void
  collega: ReactNode; scollega: (file: number) => void
  apriCartella: (id: number) => void
}) {
  const qui = useSchermo() === 'qui'
  const altri = altro(v.anime)
  const mancano = scheda.luoghi.map((l) => l.assenti).filter(Boolean).join(', ')
  const daConvertire = (scheda.problemi ?? []).some((p) => p.esito !== 'forse')
  const [fermi, inCorso] = [scheda.archivia.righe.some((r) => r.fermo), scheda.archivia.righe.some((r) => r.fase !== 'fatto' && !r.fermo)]
  const stato = [scheda.luoghi.map((l) => `${nomeLuogo[l.luogo]}${unico(v.anime) ? '' : ` ${l.episodi}`}`).join(', ') || 'Nessun file collegato',
    mancano && `mancano ${mancano}`, daConvertire && 'da convertire per il browser', fermi ? 'spostamento fermo' : inCorso && 'spostamento in corso'].filter(Boolean).join(' · ')
  return (
    <Pezzo titolo="File" stato={stato} grave={Boolean(mancano) || daConvertire || fermi}>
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
      </ul>
      <Problemi v={v} righe={scheda.problemi ?? []} />
      {scheda.soloLettura && !scheda.rinominaVideo && <p className="tenue">Questi file sono in sola lettura: l'app li apre, ma non li rinomina e non li sposta.</p>}
      {scheda.rinominaVideo && (
        <div className="azioni">
          <button onClick={rinominaVideo}><Icona nome="matita" />{!scheda.soloLettura ? 'Rinomina i file sul NAS' : unico(v.anime) ? 'Rinomina il film' : 'Rinomina i file'}</button>
        </div>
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
    </Pezzo>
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
