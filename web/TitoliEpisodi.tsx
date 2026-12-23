import { useState, type FormEvent } from 'react'
import { chiama, type DatiScheda } from './api.ts'
import { Icona } from './Icone.tsx'

/** Titoli italiani degli episodi, incollati dall'utente da AnimeClick o da un altro elenco. */
export function TitoliEpisodi({ animeId, incollati, occupato, esegui, fatto }: {
  animeId: number; incollati: DatiScheda['incollati']; occupato: boolean
  esegui: <T>(fn: () => Promise<T>) => Promise<T | undefined>; fatto: () => Promise<void>
}) {
  const [testo, setTesto] = useState('')
  const [primo, setPrimo] = useState('')
  const [nota, setNota] = useState('')
  const salva = (t: string) => esegui(async () => {
    setNota('')
    const { titoli } = await chiama<{ titoli: number }>('PUT', `/anime/${animeId}/titoli-episodi`, { testo: t, primo: Number(primo) > 0 ? Number(primo) : null })
    setNota(t ? `Salvati ${titoli} titoli in italiano.` : 'Titoli incollati rimossi.')
    setTesto('')
    await fatto()
  })
  const invia = (e: FormEvent) => { e.preventDefault(); if (testo.trim()) void salva(testo) }
  return (
    <div className="correzioni">
      {nota && <p className="riuscito" role="status">{nota}</p>}
      <details>
        <summary>Titoli degli episodi in italiano{incollati.quanti > 0 && ` (${incollati.quanti} incollati)`}</summary>
        <div className="correzioni">
          <ol className="passi">
            <li><a href={incollati.cerca} target="_blank" rel="noreferrer">Cerca l'anime su AnimeClick<Icona nome="esterno" /></a> e apri la sua pagina Episodi.</li>
            <li>Seleziona la tabella degli episodi, numeri compresi, e copiala. Va bene anche copiare tutta la pagina con Ctrl+A e Ctrl+C.</li>
            <li>Incolla qui sotto.</li>
          </ol>
          <form onSubmit={invia}>
            <label>Testo copiato
              <textarea rows={5} value={testo} onChange={(e) => setTesto(e.target.value)} maxLength={1_000_000} spellCheck={false} />
            </label>
            <label>L'episodio 1 corrisponde, in quell'elenco, all'episodio numero
              <input type="number" min="1" max="5000" value={primo} onChange={(e) => setPrimo(e.target.value)} placeholder="Automatico" />
            </label>
            <div className="azioni">
              <button disabled={occupato || !testo.trim()}>Salva titoli</button>
              {incollati.quanti > 0 && <button type="button" disabled={occupato} onClick={() => salva('')}>Torna ai titoli di TMDB</button>}
            </div>
          </form>
        </div>
      </details>
    </div>
  )
}
