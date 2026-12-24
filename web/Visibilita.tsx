import { useEffect, useState } from 'react'
import { chiama, type DatiScheda } from './api.ts'
import { Icona } from './Icone.tsx'

interface Stato { spenti: string[]; video: number; visibili: number; nascosti: number }
const TIPI = [['anime', 'Anime'], ['film', 'Film'], ['telefilm', 'Telefilm'], ['cartone', 'Cartoni'], ['spettacolo', 'Spettacoli'], ['documentario', 'Documentari']] as const

type Esegui = <T>(fn: () => Promise<T>) => Promise<T | undefined>

/** Che cosa vedono gli ospiti: un interruttore per tipo, quanti video insieme, e una prova con i propri occhi. */
export function Visibilita({ esegui, occupato }: { esegui: Esegui; occupato: boolean }) {
  const [s, setS] = useState<Stato | null>(null)
  useEffect(() => { void chiama<Stato>('GET', '/visibilita').then(setS, () => {}) }, [])
  if (!s) return null
  const salva = (m: Partial<Pick<Stato, 'spenti' | 'video'>>) => void esegui(async () => setS(await chiama<Stato>('PUT', '/visibilita', m)))
  return (
    <section>
      <h3>Che cosa vedono gli ospiti</h3>
      <p className="tenue">Solo i titoli nella tua lista che hanno file sul NAS. Mai le tue note e i tuoi voti.</p>
      <div>
        {TIPI.map(([id, nome]) => (
          <label key={id} className="interruttore">{nome}
            <input type="checkbox" role="switch" checked={!s.spenti.includes(id)} disabled={occupato} onChange={(e) => salva({ spenti: e.target.checked ? s.spenti.filter((x) => x !== id) : [...s.spenti, id] })} />
          </label>
        ))}
        <label className="interruttore"><span>Amatoriali<small>Sempre esclusi</small></span><input type="checkbox" role="switch" checked={false} disabled readOnly /></label>
      </div>
      <label>Video degli ospiti aperti insieme
        <select value={s.video} disabled={occupato} onChange={(e) => salva({ video: Number(e.target.value) })}>{Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
      </label>
      <p role="status">{s.visibili === 1 ? '1 titolo visibile' : `${s.visibili} titoli visibili`}{s.nascosti > 0 && `, ${s.nascosti === 1 ? '1 nascosto' : `${s.nascosti} nascosti`} dalla sua scheda`}.</p>
      <div><button onClick={() => location.assign('/?come=ospite#/home')}><Icona nome="occhio" />Vedi come ospite</button></div>
    </section>
  )
}

const PERCHE = {
  nas: 'Per ora non lo vedono: non ha file sul NAS.',
  tipo: 'Per ora non lo vedono: questo tipo è spento in Amici e accessi.',
  amatoriale: 'I video amatoriali non si mostrano mai agli ospiti.',
}

/** Nella scheda di ogni titolo. */
export function VisibileOspiti({ id, ospiti, occupato, esegui, cambiato }: {
  id: number; ospiti: NonNullable<DatiScheda['ospiti']>; occupato: boolean; esegui: Esegui; cambiato: (o: NonNullable<DatiScheda['ospiti']>) => void
}) {
  const mai = ospiti.motivo === 'amatoriale'
  return (
    <section>
      <h3>Ospiti</h3>
      <label className="interruttore">
        <span>Visibile agli ospiti{ospiti.motivo && <small>{PERCHE[ospiti.motivo]}</small>}</span>
        <input type="checkbox" role="switch" checked={ospiti.visibile && !mai} disabled={occupato || mai}
          onChange={(e) => void esegui(async () => cambiato(await chiama('PUT', `/anime/${id}/visibile`, { visibile: e.target.checked })))} />
      </label>
    </section>
  )
}
