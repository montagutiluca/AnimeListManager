import type { ReactNode } from 'react'
import { nomeStato, sigla, unico, type Dati, type Stato } from './api.ts'
import { Icona } from './Icone.tsx'

/** Parte richiusa di una scheda. `stato`: l'essenziale, che si legge senza aprirla; `grave` se c'è qualcosa da sistemare. */
export function Pezzo({ titolo, stato, grave, aperto, children }: { titolo: string; stato?: string; grave?: boolean; aperto?: boolean; children: ReactNode }) {
  return (
    <details className="pezzo" open={aperto} onToggle={(e) => { if (e.target === e.currentTarget && e.currentTarget.open) mostraProssimo(e.currentTarget) }}>
      <summary><span><h3>{titolo}</h3>{stato && <small className={grave ? 'errore' : undefined}>{stato}</small>}</span><Icona nome="freccia" /></summary>
      <div className="dentro">{children}</div>
    </details>
  )
}

/** Un elenco lungo si apre già sull'episodio da vedere. Si muove solo l'elenco, non la scheda. */
function mostraProssimo(dove: HTMLElement) {
  const riga = dove.querySelector('[data-prossimo]')
  const elenco = riga?.closest('.scorrevole')
  if (riga && elenco) elenco.scrollTop += riga.getBoundingClientRect().top - elenco.getBoundingClientRect().top
}

/** A che punto si è: la prima cosa che si legge. Di un video unico basta lo stato, che sta nei campi. */
export function APunto({ anime, episodio, stato, ripresa }: { anime: Dati; episodio: number; stato: Stato; ripresa: { secondi: number; durata: number } | null }) {
  if (unico(anime)) return null
  const parte = ripresa ? ripresa.secondi / ripresa.durata : 0
  return (
    <div className="punto">
      <span>{!episodio ? 'Nessun episodio visto' : anime.stagioni ? <strong>Visto fino a {sigla(anime, episodio)}</strong> : <><strong>{episodio === 1 ? '1 episodio visto' : `${episodio} episodi visti`}</strong>{anime.episodi && ` su ${anime.episodi}`}</>}</span>
      <span className="tenue">{nomeStato(stato)}</span>
      {anime.episodi && <div className="barra-ep" aria-hidden="true"><i style={{ width: `${Math.min(100, (episodio + parte) / anime.episodi * 100)}%` }} /></div>}
    </div>
  )
}
