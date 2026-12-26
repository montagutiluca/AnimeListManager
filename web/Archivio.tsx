import { useDeferredValue, useEffect, useState } from 'react'
import { STATI, chiama, infoBreve, nomeLuogo, tempo, type Luogo, type Stato, type Trovato, type Visione } from './api.ts'
import { Finestra, useAzione } from './Pannelli.tsx'
import { SpostamentiNas } from './SpostamentiNas.tsx'
import { Riordina } from './Riordina.tsx'
import { FileSingoli } from './FileSingoli.tsx'
import { Romaji } from './Icone.tsx'

type StatoGruppo = 'proposto' | 'senza' | 'confermato' | 'ignorato'
interface Gruppo {
  id: string; luogo: Luogo; nome: string; cartella: string; stagione: number; extra: boolean; file: number; episodi: string; assenti: string
  stato: StatoGruppo; sicuro: boolean; avanzi: number
  parti: { da: number; a: number; scarto: number; animeId: number; titolo: string }[]
  /** Stagioni che spiegano gli episodi rimasti fuori ma non sono nella lista. */
  mancanti: { da: number; a: number; anilistId: number; titolo: string }[]
}
interface Dati { radici: { luogo: Luogo; percorso: string; letta_il: number | null; errore: string | null }[]; gruppi: Gruppo[]
  /** Film e OAV riconosciuti dal nome di un singolo file. */
  speciali: { file: number; nome: string; luogo: Luogo; dove: string; animeId: number; titolo: string }[]
}

const SCHEDE: [StatoGruppo, string][] = [
  ['proposto', 'Da confermare'], ['senza', 'Senza proposta'], ['confermato', 'Confermati'], ['ignorato', 'Ignorati'],
]
const semplice = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function Archivio({ visioni, chiudi, carica, conAltri }: { conAltri: boolean; visioni: Visione[]; chiudi: () => void; carica: () => Promise<void> }) {
  const [dati, setDati] = useState<Dati | null>(null)
  const [scheda, setScheda] = useState<StatoGruppo>('proposto')
  const [cerca, setCerca] = useState('')
  const [scelti, setScelti] = useState(new Set<string>())
  const [inModifica, setInModifica] = useState<string | null>(null)
  const { errore, occupato, esegui } = useAzione(carica)

  const mostra = (d: Dati) => {
    setDati(d)
    setInModifica(null)
    setScelti(new Set(d.gruppi.filter((g) => g.stato === 'proposto' && g.sicuro).map((g) => g.id)))
  }
  useEffect(() => { void esegui(async () => mostra(await chiama<Dati>('GET', '/archivio'))) }, [])
  const abbina = (scelte: { gruppo: string; animeId: number | null }[]) =>
    esegui(async () => mostra(await chiama<Dati>('PUT', '/archivio/abbinamenti', { scelte })))
  const [giro, setGiro] = useState(0)
  const [riordina, setRiordina] = useState(false)
  const [fileScelto, setFileScelto] = useState<number | null>(null)
  const collegaFile = async (file: number, animeId: number | null) => {
    await chiama('PUT', `/file/${file}/anime`, { animeId, episodio: null })
    mostra(await chiama<Dati>('GET', '/archivio'))
    setFileScelto(null)
    setGiro((n) => n + 1)
  }
  const [spostati, setSpostati] = useState<string[]>([])
  /** Manda i gruppi tra gli altri video, o li riporta qui. */
  const nonAnime = (gruppi: string[], si = true) => esegui(async () => { mostra(await chiama<Dati>('POST', '/altri/gruppi', { gruppi, si })); setSpostati(si ? gruppi : []) })
  const annulla = (gruppo: string) => esegui(async () => mostra(await chiama<Dati>('POST', '/archivio/annulla', { gruppo })))
  const spunta = (id: string, si: boolean) => {
    const n = new Set(scelti)
    si ? n.add(id) : n.delete(id)
    setScelti(n)
  }

  const testo = semplice(useDeferredValue(cerca).trim())
  const visibili = (dati?.gruppi ?? []).filter((g) => g.stato === scheda &&
    (!testo || [g.nome, g.cartella, ...g.parti.map((p) => p.titolo)].some((t) => semplice(t).includes(testo))))
  const speciali = (dati?.speciali ?? []).filter((s) => !testo || [s.nome, s.dove, s.titolo].some((t) => semplice(t).includes(testo)))
  // Le caselle agiscono solo su ciò che si vede: mai su gruppi nascosti dalla ricerca.
  const attivi = visibili.filter((g) => scelti.has(g.id))
  const selezionabile = scheda === 'proposto' || scheda === 'senza'
  const riga = (g: Gruppo) => (
    <li key={g.id}>
      <div className="abbinamento">
        {selezionabile && <input type="checkbox" id={`g-${g.id}`} checked={scelti.has(g.id)} disabled={occupato} onChange={(e) => spunta(g.id, e.target.checked)} />}
        <label htmlFor={selezionabile ? `g-${g.id}` : undefined}>
          <strong>{g.nome}{g.stagione > 1 && `, stagione ${g.stagione}`}</strong>
          <small>{[nomeLuogo[g.luogo], g.cartella && g.cartella !== g.nome && g.cartella, g.episodi ? `ep. ${g.episodi}` : g.file === 1 ? '1 file' : `${g.file} file`].filter(Boolean).join(' · ')}</small>
          {g.assenti && <small className="errore">Episodi mancanti in archivio: {g.assenti}</small>}
        </label>
        {g.stato !== 'senza' && (
          <div>
            {g.stato === 'ignorato' ? <span className="tenue">Ignorato</span> : g.parti.map((p) => (
              <div key={p.animeId}>{p.titolo}{g.parti.length > 1 && <small>dal file {Math.max(p.da, p.scarto + 1)}</small>}</div>
            ))}
            {g.avanzi > 0 && <small>{g.avanzi === 1 ? '1 episodio resta fuori' : `${g.avanzi} episodi restano fuori`}</small>}
            {g.mancanti.map((m) => (
              <div key={m.anilistId} className="stagione-mancante">
                <small>{m.da === m.a ? `Il file ${m.da} sembra` : `I file ${m.da}-${m.a} sembrano`} di {m.titolo}, che non è nella tua lista.</small>
                <button disabled={occupato} aria-label={`Aggiungi ${m.titolo} alla lista`} onClick={() => esegui(async () => {
                  await chiama('POST', '/anime', { anilistId: m.anilistId, stato: 'da_guardare' })
                  mostra(await chiama<Dati>('GET', '/archivio'))
                })}>Aggiungi alla lista</button>
              </div>
            ))}
          </div>
        )}
        <div className="azioni">
          {g.stato === 'confermato' || g.stato === 'ignorato'
            ? <button disabled={occupato} onClick={() => annulla(g.id)}>{g.stato === 'ignorato' ? 'Ripristina' : 'Scollega'}</button>
            : <>
                <button disabled={occupato} aria-expanded={inModifica === g.id} onClick={() => setInModifica(inModifica === g.id ? null : g.id)}>
                  {g.stato === 'senza' ? 'Scegli' : 'Cambia'}
                </button>
                {conAltri && g.stato === 'senza' && <button disabled={occupato} aria-label={`${g.nome}: non è un anime, sposta tra gli altri video`} onClick={() => nonAnime([g.id])}>Non è un anime</button>}
                <button disabled={occupato} onClick={() => abbina([{ gruppo: g.id, animeId: null }])}>Ignora</button>
              </>}
        </div>
      </div>
      {inModifica === g.id && <ScegliAnime iniziale={g.nome} visioni={visioni} occupato={occupato}
        scegli={(animeId) => abbina([{ gruppo: g.id, animeId }])}
        aggiungi={(anilistId, stato) => esegui(async () => {
          const { animeId } = await chiama<{ animeId: number }>('POST', '/anime', { anilistId, stato })
          mostra(await chiama<Dati>('PUT', '/archivio/abbinamenti', { scelte: [{ gruppo: g.id, animeId }] }))
        })} />}
    </li>
  )
  const sicuri = visibili.filter((g) => g.sicuro)
  const dubbi = visibili.filter((g) => !g.sicuro)

  return (
    <Finestra titolo="I tuoi file" chiudi={chiudi} larga>
      <div className="carica">
        <div className="radici">
          {dati?.radici.map((r) => (
            <p key={r.luogo} className={r.errore ? 'errore' : 'tenue'}>
              {nomeLuogo[r.luogo]}, {r.percorso}: {r.errore ? `non raggiungibile (${r.errore}). ${r.letta_il ? `Uso l'elenco letto ${tempo(r.letta_il)}` : ''}`
                : r.letta_il ? `letto ${tempo(r.letta_il)}` : 'non ancora letto'}
            </p>
          ))}
        </div>
        <button disabled={occupato} onClick={() => esegui(async () => mostra(await chiama<Dati>('POST', '/archivio/scansiona')))}>Rileggi le cartelle</button>
        <button disabled={occupato} onClick={() => setRiordina(true)}>Riordina le cartelle…</button>
      </div>
      {riordina && <Riordina carica={carica} chiudi={() => { setRiordina(false); void esegui(async () => mostra(await chiama<Dati>('GET', '/archivio'))) }} />}
      <SpostamentiNas carica={carica} />
      {errore}
      {occupato && <p role="status">{dati ? 'Un momento…' : 'Leggo l\'elenco dei file…'}</p>}
      {spostati.length > 0 && <p className="riuscito" role="status">{spostati.length === 1 ? 'Spostato' : `${spostati.length} spostati`} in Altri video, tra i file da abbinare. <button className="collegamento" disabled={occupato} onClick={() => nonAnime(spostati, false)}>Annulla</button></p>}
      {dati && <>
        <div className="stati" role="group" aria-label="Abbinamenti">
          {SCHEDE.map(([id, nome]) => (
            <button key={id} aria-pressed={scheda === id} onClick={() => { setScheda(id); setInModifica(null) }}>
              {nome} <span>{dati.gruppi.filter((g) => g.stato === id).length}</span>
            </button>
          ))}
        </div>
        <label>Cerca per titolo, nome del file o cartella
          <input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} />
        </label>
        {visibili.length === 0 && <p className="tenue">{testo ? 'Nessun risultato in questo elenco.' : 'Niente da mostrare qui.'}</p>}

        {testo && <details open={visibili.length === 0}>
          <summary>Singoli file con queste parole</summary>
          <p className="tenue">Per film e OAV che tieni nella cartella di una stagione: collegane uno senza toccare gli altri.</p>
          <FileSingoli testo={testo} giro={giro} azioni={(f) => <>
            <span className="azioni">
              {f.collegato?.singolo && <button disabled={occupato} aria-label={`Scollega ${f.nome}`} onClick={() => esegui(() => collegaFile(f.id, null))}>Scollega</button>}
              <button disabled={occupato} aria-expanded={fileScelto === f.id} aria-label={`Scegli l'anime per ${f.nome}`} onClick={() => setFileScelto(fileScelto === f.id ? null : f.id)}>Scegli anime</button>
            </span>
            {fileScelto === f.id && <ScegliAnime iniziale={testo} visioni={visioni} occupato={occupato}
              scegli={(animeId) => esegui(() => collegaFile(f.id, animeId))}
              aggiungi={(anilistId, stato) => esegui(async () => collegaFile(f.id, (await chiama<{ animeId: number }>('POST', '/anime', { anilistId, stato })).animeId))} />}
          </>} />
        </details>}

        {scheda === 'proposto' ? <>
          {speciali.length > 0 && <section>
            <h3>Film e OAV tra gli altri file ({speciali.length})</h3>
            <p className="tenue">Riconosciuti dal nome del singolo file, anche se stanno nella cartella di una stagione.</p>
            <ul className="righe file-singoli">{speciali.map((s) => (
              <li key={`${s.file}-${s.animeId}`}>
                <span>{s.titolo}<small>{s.nome}</small><small>{nomeLuogo[s.luogo]}{s.dove !== '.' && ` · ${s.dove}`}</small></span>
                <button disabled={occupato} aria-label={`Collega ${s.nome} a ${s.titolo}`} onClick={() => esegui(() => collegaFile(s.file, s.animeId))}>Collega</button>
              </li>
            ))}</ul>
          </section>}
          {sicuri.length > 0 && <section>
            <h3>Corrispondenza esatta ({sicuri.length})</h3>
            <p className="tenue">Titolo e stagione coincidono e gli episodi ci stanno tutti. Scorri l'elenco e togli la spunta a ciò che non torna.</p>
            <ul className="righe abbinamenti scorrevole">{sicuri.map(riga)}</ul>
          </section>}
          {dubbi.length > 0 && <section>
            <h3>Da controllare ({dubbi.length})</h3>
            <p className="tenue">Qui la proposta può essere sbagliata: spunta quelle giuste, cambia o ignora le altre.</p>
            <ul className="righe abbinamenti">{dubbi.map(riga)}</ul>
          </section>}
        </> : <>
          {scheda === 'senza' && visibili.length > 0 && <p className="tenue">Anime che non sono nella tua lista, oppure film e serie di altro tipo. Con le caselle puoi {conAltri ? 'spostarne o ' : ''}ignorarne molti insieme.</p>}
          <ul className="righe abbinamenti">{visibili.map(riga)}</ul>
        </>}

        {selezionabile && visibili.length > 0 && (
          <div className="conferma">
            {scheda === 'proposto'
              ? <button className="primario" disabled={occupato || !attivi.length} onClick={() => abbina(attivi.map((g) => ({ gruppo: g.id, animeId: g.parti[0].animeId })))}>Conferma ({attivi.length})</button>
              : <>
                  {conAltri && <button className="primario" disabled={occupato || !attivi.length} onClick={() => nonAnime(attivi.map((g) => g.id))}>Non sono anime ({attivi.length})</button>}
                  <button className={conAltri ? '' : 'primario'} disabled={occupato || !attivi.length} onClick={() => abbina(attivi.map((g) => ({ gruppo: g.id, animeId: null })))}>Ignora ({attivi.length})</button>
                </>}
            <span className="tenue">Collegare i file non li modifica.</span>
          </div>
        )}
      </>}
    </Finestra>
  )
}

function ScegliAnime({ iniziale, visioni, occupato, scegli, aggiungi }: {
  iniziale: string; visioni: Visione[]; occupato: boolean
  scegli: (animeId: number) => void; aggiungi: (anilistId: number, stato: Stato) => void
}) {
  const [testo, setTesto] = useState(iniziale.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2'))
  const [stato, setStato] = useState<Stato>('da_guardare')
  const [trovati, setTrovati] = useState<Trovato[] | null>(null)
  const [problema, setProblema] = useState('')
  const parole = semplice(testo).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const unici = [...new Map(visioni.map((v) => [v.anime_id, v.anime])).values()]
  const miei = !parole.length ? [] : unici.filter((a) => {
    const t = semplice([a.titolo, a.originale, a.romaji, a.inglese].join(' '))
    return parole.every((p) => t.includes(p))
  }).slice(0, 12)
  const suAniList = async () => {
    setProblema('')
    try { setTrovati(await chiama('GET', `/cerca?q=${encodeURIComponent(testo.trim())}`)) } catch (e) { setProblema((e as Error).message) }
  }
  return (
    <form className="scegli" onSubmit={(e) => { e.preventDefault(); if (testo.trim()) void suAniList() }}>
      <div className="riga">
        <label>Cerca nella tua lista
          <input type="search" autoFocus value={testo} onChange={(e) => { setTesto(e.target.value); setTrovati(null) }} />
        </label>
        <button disabled={occupato || !testo.trim()}>Cerca su AniList</button>
      </div>
      {miei.length === 0 && !trovati && <p className="tenue">Nessun anime della lista contiene queste parole.</p>}
      <ul className="righe">
        {miei.map((a) => (
          <li key={a.id}>
            <span>{a.titolo}<Romaji testo={a.romaji} titolo={a.titolo} /><small>{infoBreve(a.formato, a.anno, a.episodi)}</small></span>
            <button type="button" disabled={occupato} onClick={() => scegli(a.id)}>Collega</button>
          </li>
        ))}
      </ul>
      {problema && <p className="errore" role="alert">{problema}</p>}
      {trovati && <>
        <label className="in-linea">Da AniList, aggiungi alla lista come
          <select value={stato} onChange={(e) => setStato(e.target.value as Stato)}>
            {STATI.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
          </select>
        </label>
        {trovati.length === 0 && <p>Nessun risultato su AniList.</p>}
        <ul className="righe">
          {trovati.map((t) => {
            const mio = unici.find((a) => a.anilistId === t.id)
            return (
              <li key={t.id}>
                <span>{t.title.english ?? t.title.romaji}<Romaji testo={t.title.romaji} titolo={t.title.english ?? t.title.romaji} /><small>{infoBreve(t.format, t.seasonYear, t.episodes)}</small></span>
                <button type="button" disabled={occupato} onClick={() => (mio ? scegli(mio.id) : aggiungi(t.id, stato))}>{mio ? 'Collega' : 'Aggiungi e collega'}</button>
              </li>
            )
          })}
        </ul>
      </>}
    </form>
  )
}
