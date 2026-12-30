import { useEffect, useState } from 'react'
import { chiama, data } from './api.ts'
import { Finestra, useAzione } from './Pannelli.tsx'

interface Riga {
  id: number; attuale: string; nuovo: string; estensione: string; accompagna: number; blocco: string | null; aPosto: boolean
  /** Cartella di stagione in cui finisce, se cambia. */
  cartella: string | null
  /** Nome con il titolo di TMDB, quando è diverso da quello già scritto. */
  tmdb: string | null
  nota: 'senza' | 'inglese' | 'titolo' | 'numero' | null
}
interface Dati {
  serie: boolean; usata: string; righe: Riga[]
  cartelle: { da: string; a: string; file: number; blocco: string | null }[]
  ultima: { lotto: number; quando: number; file: number; cartelle: number } | null
}
interface Esito { fatti: number; cartelle: number; errori: { nome: string; motivo: string }[] }

const NOTE = {
  senza: 'TMDB non ha il titolo di questo episodio',
  inglese: 'Il titolo non è ancora tradotto in italiano',
  titolo: 'Il titolo nel file è diverso da quello della scheda: controlla prima di spuntare',
  numero: 'Il nuovo nome non ha più il numero d\'ordine: se ti serve per la saga, aggiungilo a mano',
}
const quanti = (file: number, cartelle: number) => [
  (file > 0 || !cartelle) && (file === 1 ? '1 file' : `${file} file`), cartelle > 0 && (cartelle === 1 ? '1 cartella' : `${cartelle} cartelle`),
].filter(Boolean).join(' e ')

/** Film e serie nelle cartelle del NAS: "Serie - 5x01 - Titolo" e "Titolo (anno)". Niente cambia senza conferma. */
export function RinominaVideo({ animeId, titolo, chiudi, carica }: { animeId: number; titolo: string; chiudi: () => void; carica: () => Promise<void> }) {
  const [dati, setDati] = useState<Dati | null>(null)
  const [scelti, setScelti] = useState<Set<number>>(new Set())
  const [nomi, setNomi] = useState<Record<number, string>>({})
  const [serie, setSerie] = useState('')
  const [dividi, setDividi] = useState(false)
  const [tutti, setTutti] = useState(false)
  const [esito, setEsito] = useState<{ testo: string; errori: Esito['errori'] } | null>(null)
  const { errore, occupato, esegui } = useAzione(carica)

  /** `tieni`: i nomi già corretti a mano restano. */
  const leggi = async (s = serie, d = dividi, tieni = false) => {
    const r = await chiama<Dati>('GET', `/anime/${animeId}/rinomina-video?${new URLSearchParams({ serie: s, dividi: String(d) })}`)
    setDati(r)
    if (!tieni) setNomi({})
    setScelti(new Set(r.righe.filter((x) => (tieni && nomi[x.id] !== undefined ? scelti.has(x.id) : !x.blocco && !x.nota && !x.aPosto)).map((x) => x.id)))
  }
  useEffect(() => { void esegui(() => leggi()) }, [])

  const righe = dati?.righe ?? []
  const inOrdine = righe.filter((r) => r.aPosto).length
  const mostrate = righe.filter((r) => tutti || !r.aPosto || nomi[r.id] !== undefined)
  const attive = righe.filter((r) => scelti.has(r.id))
  const cartelle = (dati?.cartelle ?? []).filter((c) => !c.blocco).length
  const conTmdb = mostrate.filter((r) => r.tmdb && !r.blocco)
  const spunta = (id: number, si: boolean) => setScelti((p) => { const n = new Set(p); if (si) n.add(id); else n.delete(id); return n })
  const scrivi = (id: number, nome: string) => { setNomi((n) => ({ ...n, [id]: nome })); spunta(id, true) }
  const invia = (url: string, corpo: object | undefined, verbo: string) => esegui(async () => {
    setEsito(null)
    const r = await chiama<Esito>('POST', url, corpo)
    setEsito({ testo: r.fatti + r.cartelle ? `${verbo}: ${quanti(r.fatti, r.cartelle)}.` : 'Nessun file è stato modificato.', errori: r.errori })
    await leggi()
  })

  return (
    <Finestra titolo={dati && !dati.serie ? 'Rinomina il film' : 'Rinomina i file'} chiudi={chiudi} larga>
      <p className="tenue">{titolo}. {dati?.serie === false ? 'Il file prende il titolo e l\'anno della scheda.' : 'I titoli già scritti nei nomi restano: quelli di TMDB si aggiungono dove mancano.'} Puoi correggere ogni nome e tornare indietro.</p>
      {errore}
      {esito && (
        <div role="status" className="riuscito">
          <p>{esito.testo}</p>
          {esito.errori.length > 0 && <ul>{esito.errori.map((e, i) => <li key={i}><strong>{e.nome}</strong>: {e.motivo}</li>)}</ul>}
        </div>
      )}
      {!dati && occupato && <p role="status">Leggo i file…</p>}
      {dati && <>
        {dati.ultima && (
          <p className="carica">
            <span>Ultima rinomina: {quanti(dati.ultima.file, dati.ultima.cartelle)}, {data(dati.ultima.quando)}.</span>
            <button disabled={occupato} onClick={() => invia(`/rinomina/${dati.ultima!.lotto}/annulla`, undefined, 'Nome di prima ripristinato')}>Annulla l'ultima rinomina</button>
          </p>
        )}
        <form className="riga" onSubmit={(e) => { e.preventDefault(); void esegui(() => leggi()) }}>
          <label>{dati.serie ? 'Nome della serie nei file' : 'Titolo nel nome del file'} (vuoto per quello proposto)
            <input value={serie} placeholder={dati.usata} onChange={(e) => setSerie(e.target.value)} maxLength={150} />
          </label>
          <button disabled={occupato}>Applica</button>
        </form>
        {dati.serie && (
          <label className="in-linea">
            <input type="checkbox" checked={dividi} disabled={occupato} onChange={(e) => { setDividi(e.target.checked); void esegui(() => leggi(serie, e.target.checked, true)) }} />
            <span>Dividi in cartelle di stagione<small>I file sciolti vanno in «Stagione 01», «Stagione 02»… Le cartelle come «Serie 04» diventano «Stagione 04».</small></span>
          </label>
        )}
        {dati.cartelle.length > 0 && (
          <ul className="righe" aria-label="Cartelle che cambiano nome">
            {dati.cartelle.map((c) => <li key={c.da}><span>{c.da} → {c.a}<small className={c.blocco ? 'errore' : undefined}>{c.blocco ?? `${quanti(c.file, 0)}, più tutto ciò che contiene`}</small></span></li>)}
          </ul>
        )}
        {inOrdine > 0 && (inOrdine === righe.length && !cartelle && <p>Tutti i nomi sono già in ordine.</p>)}
        {inOrdine > 0 && (
          <label className="in-linea">
            <input type="checkbox" checked={tutti} onChange={(e) => setTutti(e.target.checked)} />
            {inOrdine === 1 ? 'Mostra anche il file già in ordine' : `Mostra anche i ${inOrdine} file già in ordine`}
          </label>
        )}
        {mostrate.length > 0 && <>
          <div className="azioni">
            <button disabled={occupato} onClick={() => setScelti(new Set(mostrate.filter((r) => nomi[r.id] !== undefined || !r.blocco && !r.aPosto).map((r) => r.id)))}>Seleziona tutti</button>
            <button disabled={occupato} onClick={() => setScelti(new Set())}>Deseleziona tutti</button>
            {conTmdb.length > 1 && <button disabled={occupato} onClick={() => conTmdb.forEach((r) => scrivi(r.id, r.tmdb!))}>Usa i titoli di TMDB per tutti</button>}
          </div>
          <ul className="rinomina">
            {mostrate.map((r) => {
              const modificato = nomi[r.id] !== undefined
              return (
                <li key={r.id}>
                  <input type="checkbox" aria-label={`Rinomina ${r.attuale}`} checked={scelti.has(r.id)} disabled={occupato || !modificato && (r.blocco !== null || r.aPosto)}
                    onChange={(e) => spunta(r.id, e.target.checked)} />
                  <div>
                    <p><small>Nome attuale</small>{r.attuale}</p>
                    <label>Nome nuovo, senza {r.estensione}
                      <input value={nomi[r.id] ?? r.nuovo} disabled={occupato} maxLength={230} onChange={(e) => scrivi(r.id, e.target.value)} />
                    </label>
                    {r.cartella && <small>Va nella cartella {r.cartella}</small>}
                    {r.blocco && !modificato ? <small className="errore">{r.blocco}</small> : r.nota && !modificato && <small>{NOTE[r.nota]}</small>}
                    {r.tmdb && r.tmdb !== nomi[r.id] && <button className="nome-tmdb" disabled={occupato} onClick={() => scrivi(r.id, r.tmdb!)}><span><small>Usa il titolo di TMDB</small>{r.tmdb}</span></button>}
                    {r.accompagna > 0 && <small>{r.accompagna === 1 ? 'Cambia nome anche il file dei sottotitoli o di accompagnamento.' : `Cambiano nome anche ${r.accompagna} file di accompagnamento.`}</small>}
                  </div>
                </li>
              )
            })}
          </ul>
        </>}
        {(mostrate.length > 0 || cartelle > 0) && (
          <div className="conferma">
            <button className="primario" disabled={occupato || attive.length + cartelle === 0}
              onClick={() => invia(`/anime/${animeId}/rinomina-video`, { dividi, file: attive.map((r) => ({ id: r.id, nome: (nomi[r.id] ?? r.nuovo).trim() })) }, 'Rinominati')}>
              {occupato ? 'Un momento…' : `Rinomina ${quanti(attive.length, cartelle)}`}
            </button>
            <span className="tenue">Nessun file esistente viene sovrascritto.</span>
          </div>
        )}
        {righe.length === 0 && <p className="tenue">Nessun file da rinominare.</p>}
      </>}
    </Finestra>
  )
}
