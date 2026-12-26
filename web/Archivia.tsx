import { useEffect, useState, type FormEvent } from 'react'
import { chiama, type DatiScheda, type Spostamento } from './api.ts'
import { Finestra, useAzione } from './Pannelli.tsx'

interface Dati {
  cartella: string; serie: string; etichette: boolean; confermata: boolean; auto: boolean; esiste: boolean; cartelle: string[]; radice: string
  /** Le stagioni già sul NAS da mettere in ordine insieme a questa. */
  riordino: { cartella: string; file: number } | null
  file: { id: number; episodio: number; attuale: string; nuovo: string; blocco: string | null; visto: boolean }[]
}
const quanti = (n: number) => (n === 1 ? '1 episodio' : `${n} episodi`)

/** Scelta della cartella sul NAS, una volta per serie. */
export function Archivia({ animeId, titolo, chiudi, carica }: { animeId: number; titolo: string; chiudi: () => void; carica: () => Promise<void> }) {
  const [dati, setDati] = useState<Dati | null>(null)
  const [cartella, setCartella] = useState('')
  const [serie, setSerie] = useState('')
  const [etichette, setEtichette] = useState(false)
  const [auto, setAuto] = useState(true)
  const [nonVisti, setNonVisti] = useState(false)
  const [riordina, setRiordina] = useState(true)
  const { errore, occupato, esegui } = useAzione(carica)

  const leggi = async (q: Record<string, string> = {}) => {
    const d = await chiama<Dati>('GET', `/anime/${animeId}/archivia?${new URLSearchParams(q)}`)
    setDati(d)
    setCartella(d.cartella)
    return d
  }
  useEffect(() => {
    void esegui(async () => { const d = await leggi(); setSerie(d.serie); setEtichette(d.etichette); setAuto(d.confermata ? d.auto : true) })
  }, [])
  const prova = (e = etichette) => esegui(() => leggi({ cartella, serie, etichette: String(e) }))
  const salva = (sposta: boolean) => esegui(async () => {
    const r = await chiama<{ errori: { nome: string; motivo: string }[] }>('PUT', `/anime/${animeId}/archivia`, { cartella, serie, etichette, auto, sposta, nonVisti, riordina: riordina && dati?.riordino != null })
    if (r.errori.length) throw new Error(`Salvato, ma ${r.errori.length === 1 ? 'un file del NAS è rimasto' : `${r.errori.length} file del NAS sono rimasti`} al posto di prima. ${r.errori[0].nome}: ${r.errori[0].motivo}`)
    chiudi()
  })
  const cambiata = dati !== null && cartella.trim() !== dati.cartella
  const pronti = dati?.file.filter((f) => (f.visto || nonVisti) && !f.blocco).length ?? 0
  const daVedere = dati?.file.filter((f) => !f.visto && !f.blocco).length ?? 0

  return (
    <Finestra titolo="Sposta sul NAS" chiudi={chiudi} larga>
      <p className="tenue">{titolo}. Il file viene copiato sul NAS con il nome nuovo e controllato; solo dopo l'originale va nel Cestino di Windows.</p>
      {errore}
      {!dati && occupato && <p role="status">Cerco la cartella giusta…</p>}
      {dati && <>
        <form className="archivia" onSubmit={(e: FormEvent) => { e.preventDefault(); void prova() }}>
          <label>Cartella sul NAS
            <input value={cartella} list="cartelle-nas" onChange={(e) => setCartella(e.target.value)} maxLength={300} autoComplete="off" spellCheck={false} />
          </label>
          <datalist id="cartelle-nas">{dati.cartelle.map((c) => <option key={c} value={c} />)}</datalist>
          <p className="tenue" role="status">
            {cambiata ? 'Premi "Aggiorna i nomi" per controllarla.' : dati.esiste ? 'Cartella già presente sul NAS.' : 'Cartella nuova: la creo al primo spostamento.'}
          </p>
          <label>Nome della serie nei file (vuoto per quello proposto)
            <input value={serie} onChange={(e) => setSerie(e.target.value)} maxLength={150} />
          </label>
          <label className="in-linea">
            <input type="checkbox" checked={etichette} disabled={occupato} onChange={(e) => { setEtichette(e.target.checked); void prova(e.target.checked) }} />
            Mantieni lingua e qualità nel nome, per esempio [SUB ITA]
          </label>
          <div><button disabled={occupato}>Aggiorna i nomi</button></div>
        </form>
        {dati.file.length > 0 ? (
          <ul className="righe nomi-nuovi" aria-label="Nomi sul NAS">
            {dati.file.map((f) => (
              <li key={f.id}><span>{f.nuovo}<small>ora: {f.attuale}</small>{f.blocco && <small className="errore">{f.blocco}</small>}</span><span className="stato">{f.visto ? 'Visto' : 'Da vedere'}</span></li>
            ))}
          </ul>
        ) : <p className="tenue">Sul PC non ci sono episodi di questa serie.</p>}
        {daVedere > 0 && (
          <label className="in-linea">
            <input type="checkbox" checked={nonVisti} disabled={occupato} onChange={(e) => setNonVisti(e.target.checked)} />
            Sposta anche gli episodi non ancora visti ({daVedere}), per guardarli da fuori casa
          </label>
        )}
        {dati.riordino && (
          <label className="in-linea">
            <input type="checkbox" checked={riordina} disabled={occupato} onChange={(e) => setRiordina(e.target.checked)} />
            <span>Metti in ordine anche {dati.riordino.file === 1 ? 'il file' : `i ${dati.riordino.file} file`} della serie già sul NAS: ogni stagione nella sua cartella, con nomi come 1x01
              <small className="tenue">Per vedere prima i nomi nuovi: File → Riordina le cartelle. Da lì si può anche annullare.</small></span>
          </label>
        )}
        <label className="in-linea">
          <input type="checkbox" checked={auto} disabled={occupato} onChange={(e) => setAuto(e.target.checked)} />
          D'ora in poi sposta da solo ogni episodio visto in VLC, 5 minuti dopo
        </label>
        <div className="conferma">
          {pronti > 0 && <button className="primario" disabled={occupato || cambiata} onClick={() => void salva(true)}>Salva e sposta {quanti(pronti)}</button>}
          <button className={pronti > 0 ? undefined : 'primario'} disabled={occupato || cambiata} onClick={() => void salva(false)}>{pronti > 0 ? 'Salva senza spostare' : 'Salva'}</button>
          <span className="tenue">Nessun file esistente viene sovrascritto.</span>
        </div>
      </>}
    </Finestra>
  )
}

const FASI: Record<Spostamento['fase'], string> = {
  attesa: 'In attesa', cestino: 'Copiato sul NAS, sposto l\'originale nel Cestino', fatto: 'Spostato sul NAS', riporta: 'Lo riporto sul PC', elimina: 'Riportato sul PC, tolgo la copia dal NAS',
}
export const testoFase = (r: Spostamento) => {
  if (r.fase !== 'attesa') return FASI[r.fase]
  const minuti = Math.ceil((r.dal - Date.now()) / 60_000)
  return r.inCorso ? 'Copia sul NAS in corso' : minuti > 0 && !r.errore ? `Si sposta sul NAS tra ${minuti === 1 ? 'un minuto' : `${minuti} minuti`}` : FASI.attesa
}

/** Spostamenti in corso, fermi o appena finiti. */
export function Spostamenti({ archivia, occupato, agisci }: { archivia: DatiScheda['archivia']; occupato: boolean; agisci: (id: number, azione: 'annulla' | 'riprova' | 'lascia') => void }) {
  if (!archivia.righe.length) return null
  return (
    <ul className="righe spostamenti" aria-label="Spostamenti sul NAS">
      {archivia.righe.map((r) => (
        <li key={r.id}>
          <span>Episodio {r.episodio}: {r.fermo ? 'fermo' : testoFase(r)}
            {r.errore && <small className={r.fermo ? 'errore' : undefined}>{r.errore}</small>}
            {r.fase === 'fatto' && r.nome && <small>{r.nome}, in {r.dove}</small>}
          </span>
          <span className="azioni">
            {r.fermo && <button disabled={occupato} onClick={() => agisci(r.id, 'riprova')} aria-label={`Riprova con l'episodio ${r.episodio}`}>Riprova</button>}
            {(r.fermo || r.fase === 'attesa' && !r.inCorso) && <button disabled={occupato} onClick={() => agisci(r.id, 'lascia')} aria-label={`Non spostare l'episodio ${r.episodio}`}>{r.fase === 'attesa' ? 'Non spostare' : 'Lascia così'}</button>}
            {r.fase === 'fatto' && r.annullabile && <button disabled={occupato} onClick={() => agisci(r.id, 'annulla')} aria-label={`Riporta sul PC l'episodio ${r.episodio}`}>Annulla</button>}
          </span>
        </li>
      ))}
    </ul>
  )
}
