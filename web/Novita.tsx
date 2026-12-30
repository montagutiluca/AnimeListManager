import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { chiama, tempo, type Visione } from './api.ts'
import { Finestra, useAzione } from './Pannelli.tsx'
import { Icona } from './Icone.tsx'
import { Pezzo } from './Pezzo.tsx'

interface Sito { id: string; nome: string; dominio: string; letto_il: number | null; errore: string | null }

/** Episodi usciti e non ancora visti, contando solo quelli già disponibili. */
export const restano = ({ stato, episodio, anime }: Visione) =>
  stato === 'completato' || stato === 'droppato' ? 0 : Math.max(0, (anime.usciti ?? anime.episodi ?? 0) - episodio)
export const daVedere = (n: number) => `${n.toLocaleString('it')} da vedere`

/** Il sito da cui si guarda di solito: gli altri sono di riserva. */
const PRINCIPALE = 'AnimeWorld'
const elenco = new Intl.ListFormat('it')

export function Nuovo({ v, corto }: { v: Visione; corto?: boolean }) {
  return v.nuovo ? <i className="nuovo"><Icona nome="campana" />{corto ? 'Ep.' : 'Nuovo: ep.'} {v.nuovo.episodio}</i> : null
}

/** Riquadro in cima alla scheda dell'anime. */
type SulWeb = (v: Visione, episodio: number) => void

export function Uscita({ v, occupato, visto, sulWeb }: { v: Visione; occupato: boolean; visto: () => void; sulWeb: SulWeb }) {
  if (!v.nuovo) return null
  const prima = v.nuovo.episodio - v.episodio - 1
  const principale = v.nuovo.siti.find((s) => s.nome === PRINCIPALE)
  const apri = () => sulWeb(v, v.nuovo!.episodio)
  const riserve = v.nuovo.siti.filter((s) => s !== principale)
  return (
    <div className="uscita">
      <div>
        <strong>Nuovo episodio {v.nuovo.episodio}</strong> · {v.nuovo.dub ? 'Doppiato ITA' : 'Sub ITA'}<br />
        <small>Uscito {tempo(v.nuovo.uscito_il)}{prima > 0 && `. Prima ne hai ${prima === 1 ? 'un altro' : `altri ${prima.toLocaleString('it')}`} da vedere`}</small>
      </div>
      <div className="azioni">
        {/* Con episodi arretrati l'ultimo uscito non va in evidenza: sarebbe facile aprirlo per sbaglio. */}
        {principale && <a className={prima === 0 ? 'pulsante primario' : 'pulsante'} onClick={apri} href={principale.url} target="_blank" rel="noreferrer">{prima === 0 ? 'Guarda' : `Ep. ${v.nuovo.episodio}`} su {principale.nome}<Icona nome="esterno" /></a>}
        {prima === 0 && <button disabled={occupato} onClick={visto}>Segna visto</button>}
      </div>
      {riserve.length > 0 && (
        <div className="azioni riserve">
          <small>{principale ? 'In alternativa:' : `Non ancora su ${PRINCIPALE}. Intanto:`}</small>
          {riserve.map((s) => <a key={s.nome} className={principale ? 'riserva' : 'pulsante'} onClick={apri} href={s.url} target="_blank" rel="noreferrer">{s.nome}<Icona nome="esterno" /></a>)}
        </div>
      )}
    </div>
  )
}

export function Novita({ visioni, chiudi, carica, apri, avanza, sulWeb, messaggio }: {
  visioni: Visione[]; chiudi: () => void; carica: () => Promise<void>; apri: (id: number) => void; avanza: (v: Visione) => void; sulWeb: SulWeb; messaggio: ReactNode
}) {
  const [siti, setSiti] = useState<Sito[]>([])
  const { errore, occupato, esegui } = useAzione(carica)
  useEffect(() => { chiama<{ siti: Sito[] }>('GET', '/uscite').then((d) => setSiti(d.siti), () => {}) }, [])
  const [nota, setNota] = useState('')
  const guasti = siti.filter((s) => s.errore)
  const letto = Math.min(...siti.map((s) => s.letto_il ?? 0))
  const salva = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const d = new FormData(e.currentTarget)
    setNota('')
    void esegui(async () => {
      const cambiati = siti.filter((s) => String(d.get(s.id)).trim() !== s.dominio)
      for (const s of cambiati) setSiti((await chiama<{ siti: Sito[] }>('PUT', `/siti/${s.id}`, { indirizzo: String(d.get(s.id)) })).siti)
      setNota(cambiati.length ? 'Indirizzi salvati' : "Non c'era niente da salvare")
    })
  }
  const nuove = visioni.filter((v) => v.nuovo).sort((a, b) => b.nuovo!.uscito_il - a.nuovo!.uscito_il)
  const oggi = new Date().setHours(0, 0, 0, 0)
  const ieri = new Date(oggi - 1).setHours(0, 0, 0, 0)
  const gruppi: [string, Visione[]][] = [
    ['Oggi', nuove.filter((v) => v.nuovo!.uscito_il >= oggi)],
    ['Ieri', nuove.filter((v) => v.nuovo!.uscito_il >= ieri && v.nuovo!.uscito_il < oggi)],
    ['Negli ultimi 7 giorni', nuove.filter((v) => v.nuovo!.uscito_il < ieri)],
  ]
  return (
    <Finestra titolo="Novità" chiudi={chiudi} laterale>
      {nuove.length === 0 && <p>Nessun episodio nuovo tra le serie in corso.</p>}
      {gruppi.map(([nome, voci]) => voci.length > 0 && (
        <section key={nome}>
          <h3>{nome}</h3>
          <ul className="novita">
            {voci.map((v) => {
              const n = v.nuovo!, resto = n.episodio - v.episodio
              return (
                <li key={v.id}>
                  <img src={v.anime.copertina ?? undefined} alt="" width="48" height="68" />
                  <button className="apri" onClick={() => apri(v.id)}>
                    <strong>{v.anime.titolo}</strong>
                    <span>Episodio {n.episodio} · {n.dub ? 'Doppiato ITA' : 'Sub ITA'}</span>
                    <small>{tempo(n.uscito_il)} · {elenco.format(n.siti.map((s) => s.nome))}{resto > 1 && ` · ${daVedere(resto)}`}</small>
                  </button>
                  <span className="azioni">
                    <a className="pulsante" onClick={() => sulWeb(v, n.episodio)} href={n.siti[0].url} target="_blank" rel="noreferrer" aria-label={`Apri l'episodio ${n.episodio} di ${v.anime.titolo} su ${n.siti[0].nome}`}>{resto > 1 ? `Apri ep. ${n.episodio}` : 'Apri'}<Icona nome="esterno" /></a>
                    {resto === 1 && <button onClick={() => avanza(v)} aria-label={`Segna visto l'episodio ${n.episodio} di ${v.anime.titolo}`}>Visto</button>}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      <Pezzo titolo="Siti controllati" stato={guasti.length ? `${elenco.format(guasti.map((s) => s.nome))}: non ${guasti.length === 1 ? 'leggibile' : 'leggibili'}` : siti.length ? `${siti.length} siti${letto ? `, letti ${tempo(letto)}` : ''}` : undefined} grave={guasti.length > 0}>
        <p className="tenue">I siti vengono controllati ogni 15 minuti. Qui compaiono le serie in corso, per 7 giorni dall'uscita.</p>
        {siti.map((s) => (
          <p key={s.nome} className={s.errore ? 'errore' : 'tenue'}>{s.nome}: {s.errore ? `non leggibile (${s.errore})${s.letto_il ? `, ultima lettura ${tempo(s.letto_il)}` : ''}` : s.letto_il ? `letto ${tempo(s.letto_il)}` : 'non ancora letto'}</p>
        ))}
        {errore}
        <div className="azioni"><button disabled={occupato} onClick={() => esegui(async () => setSiti((await chiama<{ siti: Sito[] }>('POST', '/uscite/aggiorna')).siti))}>{occupato ? 'Controllo…' : 'Controlla ora'}</button></div>
        {siti.length > 0 && siti.every((s) => s.id) && <form key={siti.map((s) => s.dominio).join()} className="modulo" onSubmit={salva}>
          <p className="tenue">Se un sito cambia indirizzo, di solito l'app lo segue da sola. Se non ci riesce, scrivi qui quello nuovo.</p>
          {siti.map((s) => <label key={s.id}>Indirizzo di {s.nome}<input name={s.id} defaultValue={s.dominio} required maxLength={2000} inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} /></label>)}
          <div className="azioni"><button disabled={occupato}>Salva indirizzi</button>{nota && <span role="status">{nota}</span>}</div>
        </form>}
      </Pezzo>
      {messaggio}
    </Finestra>
  )
}
