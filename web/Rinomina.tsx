import { useEffect, useState } from 'react'
import { chiama, data, nomeLuogo, type DatiScheda, type Luogo } from './api.ts'
import { TitoliEpisodi } from './TitoliEpisodi.tsx'
import { Finestra, useAzione } from './Pannelli.tsx'

interface Riga {
  id: number; luogo: Luogo; attuale: string; nuovo: string; estensione: string; accompagna: number; blocco: string | null
  nota: 'titolo' | 'senza' | 'inglese' | 'numero' | null
}
interface Dati { incollati: DatiScheda['incollati']; righe: Riga[]; aPosto: number; ultima: { lotto: number; quando: number; file: number } | null }
interface Esito { fatti: number; errori: { nome: string; motivo: string }[] }

const NOTE = {
  titolo: 'Ha già un titolo: spunta la casella solo se preferisci quello nuovo',
  numero: 'Il numero nel nome non è quello dell\'episodio collegato: spunta la casella per correggerlo',
  inglese: 'Il titolo non è ancora tradotto in italiano',
  senza: 'Titolo dell\'episodio non disponibile',
}
const quanti = (n: number) => (n === 1 ? '1 file' : `${n} file`)

export function Rinomina({ animeId, titolo, chiudi, carica }: { animeId: number; titolo: string; chiudi: () => void; carica: () => Promise<void> }) {
  const [dati, setDati] = useState<Dati | null>(null)
  const [scelti, setScelti] = useState<Set<number>>(new Set())
  const [nomi, setNomi] = useState<Record<number, string>>({})
  const [serie, setSerie] = useState('')
  const [etichette, setEtichette] = useState(() => localStorage.getItem('rinomina-etichette') === 'si')
  const [esito, setEsito] = useState<{ testo: string; errori: Esito['errori'] } | null>(null)
  const { errore, occupato, esegui } = useAzione(carica)

  const leggi = async (s = serie, e = etichette) => {
    const d = await chiama<Dati>('GET', `/anime/${animeId}/rinomina?${new URLSearchParams({ serie: s, etichette: String(e) })}`)
    setDati(d)
    setNomi({})
    setScelti(new Set(d.righe.filter((r) => !r.blocco && !r.nota).map((r) => r.id)))
  }
  useEffect(() => { void esegui(() => leggi()) }, [])

  const righe = dati?.righe ?? []
  const attive = righe.filter((r) => scelti.has(r.id))
  const spunta = (id: number, si: boolean) => setScelti((p) => { const n = new Set(p); if (si) n.add(id); else n.delete(id); return n })
  const invia = (url: string, corpo: object | undefined, verbo: string) => esegui(async () => {
    setEsito(null)
    const r = await chiama<Esito>('POST', url, corpo)
    setEsito({ testo: r.fatti ? `${verbo}: ${quanti(r.fatti)}.` : 'Nessun file è stato modificato.', errori: r.errori })
    await leggi()
  })

  return (
    <Finestra titolo="Rinomina i file" chiudi={chiudi} larga>
      <p className="tenue">{titolo}. Cambia solo il nome: i file restano nella loro cartella e puoi tornare indietro. Per un riepilogo o uno speciale scrivi una R dopo il numero dell'episodio che lo precede, per esempio 13R: resta visibile ma non conta come episodio.</p>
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
            <span>Ultima rinomina: {quanti(dati.ultima.file)}, {data(dati.ultima.quando)}.</span>
            <button disabled={occupato} onClick={() => invia(`/rinomina/${dati.ultima!.lotto}/annulla`, undefined, 'Nome di prima ripristinato')}>Annulla l'ultima rinomina</button>
          </p>
        )}
        <TitoliEpisodi animeId={animeId} incollati={dati.incollati} occupato={occupato} esegui={esegui} fatto={() => leggi()} />
        <form className="riga" onSubmit={(e) => { e.preventDefault(); void esegui(() => leggi()) }}>
          <label>Nome della serie nei file (vuoto per quello proposto)
            <input value={serie} onChange={(e) => setSerie(e.target.value)} maxLength={150} />
          </label>
          <button disabled={occupato}>Applica</button>
        </form>
        <label className="in-linea">
          <input type="checkbox" checked={etichette} disabled={occupato}
            onChange={(e) => { const si = e.target.checked; setEtichette(si); localStorage.setItem('rinomina-etichette', si ? 'si' : 'no'); void esegui(() => leggi(serie, si)) }} />
          Mantieni lingua e qualità nel nome, per esempio [SUB ITA] e [FHD]
        </label>
        {dati.aPosto > 0 && <p className="tenue">{dati.aPosto === 1 ? '1 file ha già il nome giusto.' : `${dati.aPosto} file hanno già il nome giusto.`}</p>}
        {righe.length > 0 && <>
          <div className="azioni">
            <button disabled={occupato} onClick={() => setScelti(new Set(righe.filter((r) => !r.blocco || nomi[r.id] !== undefined).map((r) => r.id)))}>Seleziona tutti</button>
            <button disabled={occupato} onClick={() => setScelti(new Set())}>Deseleziona tutti</button>
          </div>
          <ul className="rinomina">
            {righe.map((r) => {
              const modificato = nomi[r.id] !== undefined
              return (
                <li key={r.id}>
                  <input type="checkbox" aria-label={`Rinomina ${r.attuale}`} checked={scelti.has(r.id)} disabled={occupato || (r.blocco !== null && !modificato)}
                    onChange={(e) => spunta(r.id, e.target.checked)} />
                  <div>
                    <p><small>{nomeLuogo[r.luogo]}, nome attuale</small>{r.attuale}</p>
                    <label>Nome nuovo, senza {r.estensione}
                      <input value={nomi[r.id] ?? r.nuovo} disabled={occupato} maxLength={240}
                        onChange={(e) => { setNomi({ ...nomi, [r.id]: e.target.value }); spunta(r.id, true) }} />
                    </label>
                    {r.blocco && !modificato ? <small className="errore">{r.blocco}</small> : r.nota && !modificato && <small>{NOTE[r.nota]}</small>}
                    {r.accompagna > 0 && <small>{r.accompagna === 1 ? 'Cambia nome anche il file dei sottotitoli o di accompagnamento.' : `Cambiano nome anche ${r.accompagna} file di accompagnamento.`}</small>}
                  </div>
                </li>
              )
            })}
          </ul>
          <div className="conferma">
            <button className="primario" disabled={occupato || !attive.length}
              onClick={() => invia(`/anime/${animeId}/rinomina`, { file: attive.map((r) => ({ id: r.id, nome: (nomi[r.id] ?? r.nuovo).trim() })) }, 'Rinominati')}>
              {occupato ? 'Un momento…' : `Rinomina ${quanti(attive.length)}`}
            </button>
            <span className="tenue">Nessun file esistente viene sovrascritto.</span>
          </div>
        </>}
        {righe.length === 0 && dati.aPosto === 0 && <p className="tenue">Nessun episodio numerato da rinominare.</p>}
      </>}
    </Finestra>
  )
}
