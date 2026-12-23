import { useEffect, useState, type ReactNode } from 'react'
import { altro, chiama, nomeLuogo, type FileTrovato, type Visione } from './api.ts'

/** Elenco dei file che contengono le parole cercate. `giro` cambia quando i collegamenti vanno riletti. */
export function FileSingoli({ testo, giro, azioni, trovati }: {
  testo: string; giro: number; azioni: (f: FileTrovato) => ReactNode; trovati?: (n: number) => void
}) {
  const [esito, setEsito] = useState<{ totale: number; file: FileTrovato[] } | null>(null)
  const [problema, setProblema] = useState('')
  useEffect(() => {
    let vivo = true
    const t = setTimeout(async () => {
      try {
        const r = await chiama<{ totale: number; file: FileTrovato[] }>('GET', `/file?q=${encodeURIComponent(testo.slice(0, 300))}`)
        if (vivo) { setEsito(r); setProblema(''); trovati?.(r.totale) }
      } catch (e) { if (vivo) setProblema((e as Error).message) }
    }, 250)
    return () => { vivo = false; clearTimeout(t) }
  }, [testo, giro])
  if (problema) return <p className="errore" role="alert">{problema}</p>
  if (!esito) return <p className="tenue" role="status">Cerco…</p>
  return <>
    {esito.totale === 0 && <p className="tenue" role="status">Nessun file con queste parole.</p>}
    <ul className="righe file-singoli">
      {esito.file.map((f) => (
        <li key={f.id}>
          <span>{f.nome}<small>{nomeLuogo[f.luogo]}{f.dove !== '.' && ` · ${f.dove}`}</small>
            {f.collegato && <small>Ora collegato a {f.collegato.titolo}, ep. {f.collegato.episodio}</small>}</span>
          {azioni(f)}
        </li>
      ))}
    </ul>
    {esito.totale > esito.file.length && <p className="tenue">Mostro i primi {esito.file.length} di {esito.totale}: aggiungi una parola per restringere.</p>}
  </>
}

/** Nella scheda: collega a questo anime un file che sta nella cartella di un'altra stagione. */
export function CollegaFile({ v, occupato, esegui, fatto }: {
  v: Visione; occupato: boolean; esegui: <T>(fn: () => Promise<T>) => Promise<T | undefined>; fatto: () => Promise<void>
}) {
  const [aperto, setAperto] = useState(false)
  // Il sottotitolo distingue lo speciale dalla serie: "Boku no Hero Academia: Sukue! Kyuujo Kunren!".
  const [testo, setTesto] = useState((v.anime.romaji ?? v.anime.titolo).split(/:\s/).at(-1)!)
  const [episodio, setEpisodio] = useState('')
  const [nota, setNota] = useState('')
  const [giro, setGiro] = useState(0)
  const collega = (f: FileTrovato) => esegui(async () => {
    setNota('')
    const r = await chiama<{ episodio: number }>('PUT', `/file/${f.id}/anime`, { animeId: v.anime_id, episodio: Number(episodio) > 0 ? Number(episodio) : null })
    setNota(altro(v.anime) ? `Collegato: ${f.nome}` : `Collegato come episodio ${r.episodio}: ${f.nome}`)
    setEpisodio('')
    setGiro((n) => n + 1)
    await fatto()
  })
  return (
    <details onToggle={(e) => setAperto(e.currentTarget.open)}>
      <summary>Collega un singolo file</summary>
      {aperto && <div className="correzioni">
        <p className="tenue">{altro(v.anime) ? 'Per aggiungere un\'altra versione, per esempio con una lingua diversa. ' : 'Per film e OAV che tieni nella cartella di una stagione. '}Il file non viene spostato.</p>
        <label>Parole nel nome del file o della cartella
          <input type="search" value={testo} onChange={(e) => setTesto(e.target.value)} />
        </label>
        {v.anime.episodi !== 1 && <label>Episodio di questo anime
          <input type="number" min="1" max={v.anime.episodi ?? 5000} placeholder="Automatico" value={episodio} onChange={(e) => setEpisodio(e.target.value)} />
        </label>}
        {nota && <p className="riuscito" role="status">{nota}</p>}
        {testo.trim() && <FileSingoli testo={testo} giro={giro} azioni={(f) => f.collegato?.animeId === v.anime_id
          ? <small>Già collegato</small>
          : <button disabled={occupato} aria-label={`Collega ${f.nome}`} onClick={() => collega(f)}>Collega</button>} />}
      </div>}
    </details>
  )
}
