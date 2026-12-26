import { useEffect, useState } from 'react'
import { chiama, type SpostamentoSerie } from './api.ts'
import { Spostamenti, testoFase } from './Archivia.tsx'
import { useAzione } from './Pannelli.tsx'
import { perSerie, riassunto, type Serie } from './spostamenti.ts'

const adesso = (s: Serie) => {
  if (s.inCorso) return `Episodio ${s.inCorso.episodio}: ${testoFase(s.inCorso)}`
  if (s.fermi) return s.fermi === 1 ? '1 episodio fermo: apri per riprovare' : `${s.fermi} episodi fermi: apri per riprovare`
  if (s.finiti === s.totale) return 'Finito'
  const prossimo = s.righe.find((r) => r.fase !== 'fatto')!
  return `Episodio ${prossimo.episodio}: ${prossimo.errore ?? testoFase(prossimo)}`
}

/** Nella finestra dei file: gli spostamenti di tutte le serie, in corso, in coda, fermi o finiti nelle ultime 12 ore. */
export function SpostamentiNas({ carica }: { carica: () => Promise<void> }) {
  const [righe, setRighe] = useState<SpostamentoSerie[] | null>(null)
  /** Aperto da solo se c'è qualcosa da seguire; poi decide chi guarda. */
  const [aperto, setAperto] = useState<boolean | null>(null)
  const [perso, setPerso] = useState(false)
  const { errore, occupato, esegui } = useAzione(carica)
  const leggi = async () => {
    try {
      const { righe: r } = await chiama<{ righe: SpostamentoSerie[] }>('GET', '/spostamenti')
      setRighe(r)
      if (r.length) setAperto((a) => a ?? r.some((x) => x.fase !== 'fatto' || x.fermo))
      setPerso(false)
    } catch { setPerso(true) }
  }
  const attivi = righe?.some((r) => r.fase !== 'fatto' && !r.fermo) ?? false
  const finiti = righe?.filter((r) => r.fase === 'fatto').length ?? 0
  useEffect(() => {
    void leggi()
    // Anche senza spostamenti attivi: ne può partire uno da solo, dopo un episodio visto in VLC.
    const t = setInterval(() => { if (!document.hidden) void leggi() }, attivi ? 3000 : 15_000)
    return () => clearInterval(t)
  }, [attivi])
  // A ogni episodio arrivato sul NAS si aggiorna anche la lista dietro.
  useEffect(() => { if (finiti) void carica() }, [finiti])

  if (!righe) return perso ? <p className="errore" role="alert">Non riesco a leggere gli spostamenti sul NAS.</p> : null
  if (!righe.length) return <p className="tenue">Spostamenti sul NAS: nessuno in corso.</p>
  return (
    <details className="spostamenti-nas" open={aperto ?? false} onToggle={(e) => { if (e.target === e.currentTarget) setAperto(e.currentTarget.open) }}>
      <summary><strong>Spostamenti sul NAS</strong> <span className="tenue" role="status">{riassunto(righe)}{finiti > 0 && ' nelle ultime 12 ore'}</span></summary>
      {perso && <p className="errore" role="alert">Collegamento perso: l'elenco può non essere aggiornato.</p>}
      {errore}
      <ul className="righe">
        {perSerie(righe).map((s) => (
          <li key={s.animeId}>
            <div className="testa"><strong>{s.titolo}</strong><span className="tenue">{s.finiti} di {s.totale}</span></div>
            <progress value={s.finiti} max={s.totale} aria-label={`${s.titolo}: ${s.finiti} di ${s.totale} spostati`} />
            <details>
              <summary className={s.fermi && !s.inCorso ? 'errore' : 'tenue'}>{adesso(s)}</summary>
              <Spostamenti archivia={{ auto: false, righe: s.righe }} occupato={occupato}
                agisci={(id, azione) => void esegui(async () => { await chiama('POST', `/spostamenti/${id}/${azione}`); await leggi() })} />
            </details>
          </li>
        ))}
      </ul>
    </details>
  )
}
