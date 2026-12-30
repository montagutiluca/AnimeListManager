import { useEffect, useRef, useState } from 'react'
import { LINGUE, nomeLingua, unico, type DatiScheda, type Lingua, type Visione } from './api.ts'
import { Icona } from './Icone.tsx'

/** Menu con caselle: si scelgono più lingue senza che si chiuda, e ogni scelta si salva subito. */
export function MenuLingue({ scelte, salva }: { scelte: Lingua[]; salva: (l: Lingua[]) => Promise<boolean> }) {
  const [aperto, setAperto] = useState(false)
  const [mie, setMie] = useState(scelte)
  const casa = useRef<HTMLDivElement>(null)
  const pulsante = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const coda = useRef<Promise<unknown>>(Promise.resolve())
  const attesa = useRef(0)
  const elenco = scelte.join()
  useEffect(() => { if (!attesa.current) setMie(scelte) }, [elenco])
  useEffect(() => {
    if (!aperto) return
    menu.current?.scrollIntoView({ block: 'nearest' })
    const fuori = (e: PointerEvent) => { if (!casa.current?.contains(e.target as Node)) setAperto(false) }
    addEventListener('pointerdown', fuori)
    return () => removeEventListener('pointerdown', fuori)
  }, [aperto])
  const cambia = (id: Lingua, si: boolean) => {
    const nuove = LINGUE.map((l) => l.id).filter((x) => (x === id ? si : mie.includes(x)))
    setMie(nuove)
    attesa.current++
    // Una alla volta: due tocchi veloci non possono arrivare al contrario.
    coda.current = coda.current.then(async () => {
      const riuscito = await salva(nuove)
      attesa.current--
      if (!riuscito) setMie(scelte)
    })
  }
  return (
    <div className="campo menu-lingue" ref={casa}
      onBlur={(e) => { if (e.relatedTarget && !casa.current?.contains(e.relatedTarget as Node)) setAperto(false) }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !aperto) return
        // Esc chiude il menu, non tutta la scheda.
        e.preventDefault()
        e.stopPropagation()
        setAperto(false)
        pulsante.current?.focus()
      }}>
      <span id="lingua-nome">Lingua</span>
      <button ref={pulsante} type="button" id="lingua-scelte" aria-expanded={aperto} aria-controls="lingua-menu" aria-labelledby="lingua-nome lingua-scelte" onClick={() => setAperto(!aperto)}>
        <span title={mie.map(nomeLingua).join(', ') || undefined}>{mie.map(nomeLingua).join(', ') || 'Non indicata'}</span><Icona nome="freccia" />
      </button>
      {/* tabIndex: premendo sul nome il fuoco resta nel menu. Senza, va alla finestra e il menu si chiude prima del clic. */}
      {aperto && <div ref={menu} id="lingua-menu" className="menu" tabIndex={-1} role="group" aria-labelledby="lingua-nome">
        {LINGUE.map((l) => (
          <label key={l.id}><input type="checkbox" checked={mie.includes(l.id)} onChange={(e) => cambia(l.id, e.target.checked)} />{l.nome}</label>
        ))}
      </div>}
    </div>
  )
}

/** Un elenco troppo spezzettato non si legge: basta quanti sono. */
const inEpisodi = (testo: string, quanti: number) => (testo.length > 40 ? `in ${quanti} episodi` : testo.startsWith('stagion') ? `in ${testo}` : quanti === 1 ? `nell'episodio ${testo}` : `negli episodi ${testo}`)

/** Che cosa c'è davvero nei file, e dove non corrisponde alle lingue indicate. */
export function LingueNeiFile({ v, tracce, occupato, aggiungi }: { v: Visione; tracce: DatiScheda['tracce']; occupato: boolean; aggiungi: (l: Lingua[]) => void }) {
  if (!tracce?.totale) return null
  if (!tracce.noti) return <p className="tenue">{unico(v.anime) ? 'Il file non dice' : 'I file non dicono'} in che lingua {unico(v.anime) ? 'è' : 'sono'}.</p>
  const di = (l: Lingua) => tracce.lingue.find((x) => x.id === l)
  const { inPiu = [], mancano = [] } = v.tracce ?? {}
  const solo = unico(v.anime)
  const parziale = tracce.noti < tracce.totale && <p className="tenue">La lingua è scritta in {tracce.noti} episodi su {tracce.totale}: degli altri non si sa.</p>
  if (!inPiu.length && !mancano.length) return <><p className="tenue">{solo ? 'Nel file' : 'Nei file'}: {tracce.lingue.map((l) => nomeLingua(l.id)).join(', ')}.</p>{parziale}</>
  return (
    <div className="problemi">
      <p>{v.lingue.length > 0 && <b className="manca" aria-hidden="true">!</b>}<strong>{v.lingue.length ? `Lingue diverse da${solo ? 'l file' : 'i file'}` : `Lingue trovate ne${solo ? 'l file' : 'i file'}`}</strong></p>
      <ul className="righe">
        {mancano.map((l) => {
          const t = di(l)
          return <li key={l}><span>{nomeLingua(l)}: {solo ? 'non risulta nel file' : t ? `manca ${inEpisodi(t.senza, t.quantiSenza)}` : 'non risulta in nessun file'}</span></li>
        })}
        {inPiu.map((l) => {
          const t = di(l)
          return (
            <li key={l}><span>{nomeLingua(l)}: {solo || !t ? 'c\'è nel file' : t.quanti === tracce.totale ? 'c\'è in tutti gli episodi' : `c'è ${inEpisodi(t.episodi, t.quanti)}`}</span>
              <button disabled={occupato} aria-label={`Aggiungi ${nomeLingua(l)}`} onClick={() => aggiungi([l])}><Icona nome="piu" />Aggiungi</button></li>
          )
        })}
      </ul>
      {parziale}
    </div>
  )
}
