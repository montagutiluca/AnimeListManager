import { useDeferredValue, useEffect, useState } from 'react'
import { chiama, infoBreve, type VoceSerie } from './api.ts'
import { Finestra, useAzione } from './Pannelli.tsx'
import { Romaji } from './Icone.tsx'

interface Serie {
  id: number; animeId: number; titolo: string; presenti: number; seguita: boolean
  mancanti: (VoceSerie & { ignorato: boolean })[]
}
const semplice = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function Stagioni({ chiudi, carica, apri }: { chiudi: () => void; carica: () => Promise<void>; apri: (animeId: number) => void }) {
  const [serie, setSerie] = useState<Serie[] | null>(null)
  const [scheda, setScheda] = useState<'seguite' | 'altre' | 'ignorate'>('seguite')
  const [cerca, setCerca] = useState('')
  const { errore, occupato, esegui } = useAzione(carica)
  const leggi = async () => setSerie(await chiama<Serie[]>('GET', '/mancanti'))
  useEffect(() => { void esegui(leggi) }, [])

  const testo = semplice(useDeferredValue(cerca).trim())
  const elenco = (tipo: typeof scheda) => (serie ?? []).filter((s) => tipo === 'ignorate' || s.seguita === (tipo === 'seguite'))
    .map((s) => ({ ...s, mancanti: s.mancanti.filter((m) => m.ignorato === (tipo === 'ignorate')) })).filter((s) => s.mancanti.length)
  const conta = (tipo: typeof scheda) => elenco(tipo).reduce((n, s) => n + s.mancanti.length, 0)
  const visibili = elenco(scheda).filter((s) => !testo || [s.titolo, ...s.mancanti.flatMap((m) => [m.titolo, m.romaji ?? ''])].some((t) => semplice(t).includes(testo)))
  const ignora = (m: VoceSerie, ignorato: boolean) => esegui(async () => { await chiama('PUT', `/mancanti/${m.anilistId}`, { ignorato }); await leggi() })
  const aggiungi = (m: VoceSerie) => esegui(async () => { await chiama('POST', '/anime', { anilistId: m.anilistId, stato: 'da_guardare' }); await leggi() })

  return (
    <Finestra titolo="Stagioni che ti mancano" chiudi={chiudi} larga>
      <p className="tenue">Stagioni e film collegati agli anime della tua lista, ma non ancora aggiunti.</p>
      {errore}
      {!serie && occupato && <p role="status">Carico le serie…</p>}
      {serie && <>
        <div className="stati" role="group" aria-label="Gruppi">
          {([['seguite', 'Serie che segui o hai visto'], ['altre', 'Serie da guardare'], ['ignorate', 'Non mi interessano']] as const).map(([id, nome]) => (
            <button key={id} aria-pressed={scheda === id} onClick={() => setScheda(id)}>{nome} <span>{conta(id)}</span></button>
          ))}
        </div>
        <label>Cerca
          <input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} />
        </label>
        {visibili.length === 0 && <p className="tenue">{testo ? 'Nessun risultato in questo elenco.' : 'Niente da mostrare qui.'}</p>}
        <ul className="mancanti">
          {visibili.map((s) => (
            <li key={s.id}>
              <h3><button className="collegamento" onClick={() => apri(s.animeId)}>{s.titolo}</button></h3>
              <ul className="righe">
                {s.mancanti.map((m) => (
                  <li key={m.anilistId}>
                    <img src={m.copertina ?? undefined} alt="" loading="lazy" width="40" height="58" />
                    <span>{m.titolo}<Romaji testo={m.romaji} titolo={m.titolo} />
                      <small>{[m.stato_uscita === 'NOT_YET_RELEASED' && 'Non ancora uscito', m.stato_uscita === 'RELEASING' && 'In uscita', infoBreve(m.formato, m.anno, m.episodi)].filter(Boolean).join(' · ')}</small>
                    </span>
                    <span className="azioni">
                      {!m.ignorato && <button disabled={occupato} onClick={() => aggiungi(m)} aria-label={`Aggiungi ${m.titolo}`}>Aggiungi</button>}
                      <button disabled={occupato} onClick={() => ignora(m, !m.ignorato)} aria-label={`${m.ignorato ? 'Ripristina' : 'Ignora'} ${m.titolo}`}>{m.ignorato ? 'Ripristina' : 'Ignora'}</button>
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </>}
    </Finestra>
  )
}
