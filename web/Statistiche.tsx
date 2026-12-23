import { useEffect, useState, type ReactNode } from 'react'
import { chiama, infoBreve } from './api.ts'
import { Finestra, useAzione } from './Pannelli.tsx'
import { Icona, Romaji } from './Icone.tsx'

interface Voce { nome: string | number; quanti: number }
interface Periodo {
  anno: number | null; finiti: number; rewatch: number; episodi: number; minuti: number; senzaDurata: number
  votoMedio: number | null; voti: number[]; generi: Voce[]; amici: Voce[]; decenni: Voce[]; mesi: number[] | null
  migliori: { voto: number; totale: number; anime: { visione: number; titolo: string; copertina: string | null }[] }
}
interface SenzaAnno { visione: number; titolo: string; romaji: string | null; copertina: string | null; uscita: number | null; formato: string | null }
interface Dati { periodi: Periodo[]; senzaAnno: SenzaAnno[] }

const n = (x: number) => x.toLocaleString('it')
const quanti = (x: number, uno: string, tanti: string) => `${n(x)} ${x === 1 ? uno : tanti}`
const MESI = Array.from({ length: 12 }, (_, i) => new Date(2000, i).toLocaleDateString('it', { month: 'long' }))
const ADESSO = new Date().getFullYear()
/** Primo anno con date vere. */
const INIZIO = 2026

function durata(minuti: number) {
  const ore = Math.round(minuti / 60)
  if (ore < 1) return `${minuti} min`
  return ore < 48 ? `${ore} ore` : `${n(ore)} ore`
}

/** Con molti anni il grafico scorre: si parte dai più recenti. */
const allaFine = (e: HTMLElement | null) => { if (e) e.scrollLeft = e.scrollWidth }

/** Colonne: un solo colore, valore sopra ogni colonna diversa da zero. */
function Colonne({ titolo, voci, unita }: { titolo: string; voci: { nome: string; corto?: string; quanti: number }[]; unita: [string, string] }) {
  const max = Math.max(...voci.map((v) => v.quanti))
  return (
    <section>
      <h3>{titolo}</h3>
      <ol className="colonne" ref={allaFine}>
        {voci.map((v) => (
          <li key={v.nome} title={`${v.nome}: ${quanti(v.quanti, ...unita)}`}>
            <span className="nascosto">{v.nome}: {quanti(v.quanti, ...unita)}</span>
            <b aria-hidden="true">{v.quanti > 0 ? n(v.quanti) : ''}</b>
            <i aria-hidden="true" style={{ height: `${max ? (v.quanti / max) * 100 : 0}px` }} />
            <small aria-hidden="true">{v.corto ?? v.nome}</small>
          </li>
        ))}
      </ol>
    </section>
  )
}

function Barre({ titolo, voci, unita }: { titolo: string; voci: Voce[]; unita: [string, string] }) {
  const max = Math.max(...voci.map((v) => v.quanti))
  return (
    <section>
      <h3>{titolo}</h3>
      <ul className="barre">
        {voci.map((v) => (
          <li key={v.nome} title={`${v.nome}: ${quanti(v.quanti, ...unita)}`}>
            <span>{v.nome}</span>
            <span className="corsia"><i aria-hidden="true" style={{ width: `${(v.quanti / max) * 100}%` }} /><b>{n(v.quanti)}</b></span>
          </li>
        ))}
      </ul>
    </section>
  )
}

const Numero = ({ nome, valore, nota }: { nome: string; valore: string; nota?: string }) => <div><dt>{nome}</dt><dd>{valore}{nota && <small>{nota}</small>}</dd></div>

export function Statistiche({ chiudi, carica, apri, messaggio, avvisa, altri }: { altri: boolean
  chiudi: () => void; carica: () => Promise<void>; apri: (id: number) => void; messaggio: ReactNode
  avvisa: (testo: string, annulla: () => Promise<void>) => void
}) {
  const [dati, setDati] = useState<Dati | null>(null)
  const [anno, setAnno] = useState<number | null>(null)
  const { errore, occupato, esegui } = useAzione(carica)
  const leggi = async () => setDati(await chiama<Dati>('GET', `/statistiche${altri ? '?altri=true' : ''}`))
  useEffect(() => { void esegui(leggi) }, [])
  const unita: [string, string] = altri ? ['titolo', 'titoli'] : ['anime', 'anime']
  const cosa = altri ? 'Titoli' : 'Anime'
  const p = dati?.periodi.find((x) => x.anno === anno) ?? dati?.periodi[0]
  const anni = dati?.periodi.filter((x) => x.anno !== null) ?? []
  const conFiniti = anni.filter((x) => x.finiti > 0)

  const segna = (visioni: number[], scelto: number) => esegui(async () => {
    await chiama('PUT', '/statistiche/anno', { visioni, anno: scelto })
    await leggi()
    avvisa(`${quanti(visioni.length, `${unita[0]} segnato`, `${unita[1]} segnati`)} come ${visioni.length === 1 ? 'visto' : 'visti'} nel ${scelto}`, async () => {
      await chiama('PUT', '/statistiche/anno', { visioni, anno: null })
      await leggi()
    })
    return true
  })

  return (
    <Finestra titolo={altri ? 'Statistiche di film e serie' : 'Statistiche'} chiudi={chiudi} larga>
      {errore}
      {!p && !errore && <p role="status">Faccio i conti…</p>}
      {dati && p && <>
        <div className="stati periodi" role="group" aria-label="Periodo">
          {dati.periodi.map((x) => <button key={x.anno ?? 0} aria-pressed={x === p} onClick={() => setAnno(x.anno)}>{x.anno ?? 'Totale'}</button>)}
        </div>

        <dl className="numeri">
          <Numero nome={p.anno ? `${cosa} finiti nel ${p.anno}` : `${cosa} finiti`} valore={n(p.finiti)} nota={p.rewatch > 0 ? `di cui ${quanti(p.rewatch, 'rewatch', 'rewatch')}` : undefined} />
          <Numero nome="Episodi visti" valore={n(p.episodi)} />
          <Numero nome="Tempo stimato" valore={p.minuti > 0 ? durata(p.minuti) : 'Non ancora noto'} nota={p.minuti > 0 && p.senzaDurata > 0 ? `senza ${quanti(p.senzaDurata, 'episodio', 'episodi')} di durata ignota` : undefined} />
          <Numero nome="Voto medio" valore={p.votoMedio === null ? 'Nessun voto' : p.votoMedio.toLocaleString('it', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} nota={p.votoMedio === null ? undefined : `su ${quanti(p.voti.reduce((a, b) => a + b, 0), 'votato', 'votati')}`} />
        </dl>

        {p.anno === null && dati.senzaAnno.length > 0 && <Assegna unita={unita} voci={dati.senzaAnno} occupato={occupato} segna={segna} apri={apri} />}

        <div className="grafici">
          {p.anno === null && conFiniti.length > 1 && <Colonne titolo={`${cosa} finiti per anno`} unita={unita}
            voci={Array.from({ length: conFiniti[0].anno! - conFiniti.at(-1)!.anno! + 1 }, (_, i) => {
              const a = conFiniti.at(-1)!.anno! + i
              return { nome: String(a), corto: `’${String(a).slice(2)}`, quanti: conFiniti.find((x) => x.anno === a)?.finiti ?? 0 }
            })} />}
          {p.mesi && <Colonne titolo="Episodi mese per mese" unita={['episodio', 'episodi']} voci={p.mesi.map((q, i) => ({ nome: MESI[i], corto: MESI[i][0].toUpperCase(), quanti: q }))} />}
          {p.votoMedio !== null && <Colonne titolo="Voti" unita={unita} voci={p.voti.map((q, i) => ({ nome: `Voto ${i + 1}`, corto: String(i + 1), quanti: q }))} />}
          {p.generi.length > 0 && <Barre titolo="Generi più visti" voci={p.generi} unita={unita} />}
          {p.decenni.length > 1 && <Barre titolo="Quando sono usciti" voci={p.decenni.map((d) => ({ nome: `Anni ${d.nome}`, quanti: d.quanti }))} unita={unita} />}
          {p.amici.length > 0 && <Barre titolo="Visti con" voci={p.amici} unita={unita} />}
        </div>

        {p.migliori.totale > 0 && (
          <section>
            <h3>I preferiti: voto {p.migliori.voto}{p.migliori.totale > p.migliori.anime.length && <small> (12 di {n(p.migliori.totale)})</small>}</h3>
            <ul className="preferiti">
              {p.migliori.anime.map((a) => <li key={a.visione}><button className="apri" onClick={() => apri(a.visione)}><img src={a.copertina ?? undefined} alt="" loading="lazy" width="100" height="150" /><span>{a.titolo}</span></button></li>)}
            </ul>
          </section>
        )}
        {p.anno === INIZIO && <p className="tenue">L'app registra le date dal 20 dicembre {INIZIO}: di quest'anno mancano gli episodi visti prima.</p>}
        {p.anno !== null && p.mesi && conFiniti.includes(p) && <p className="tenue">I mesi contano solo gli episodi di cui si conosce il giorno. Gli altri rientrano nel totale dell'anno in cui hai finito la serie.</p>}
      </>}
      {messaggio}
    </Finestra>
  )
}

/** Scelta dell'anno per le serie già viste, anche tante alla volta. */
function Assegna({ voci, occupato, segna, apri, unita }: { unita: [string, string]; voci: SenzaAnno[]; occupato: boolean; segna: (v: number[], anno: number) => Promise<boolean | undefined>; apri: (id: number) => void }) {
  const [aperto, setAperto] = useState(false)
  const [anno, setAnno] = useState(ADESSO)
  const [cerca, setCerca] = useState('')
  const [scelte, setScelte] = useState<Set<number>>(new Set())
  const [mostra, setMostra] = useState(50)
  const possibili = voci.filter((v) => !v.uscita || v.uscita - 1 <= anno)
  const q = cerca.trim().toLowerCase()
  const trovate = possibili.filter((v) => !q || `${v.titolo} ${v.romaji ?? ''}`.toLowerCase().includes(q))
  const attive = possibili.filter((v) => scelte.has(v.visione)).map((v) => v.visione)
  const cambia = (id: number) => setScelte((s) => { const x = new Set(s); if (!x.delete(id)) x.add(id); return x })
  if (!aperto) return (
    <div className="uscita">
      <div>
        <strong>{quanti(voci.length, `${unita[0]} finito è senza anno`, `${unita[1]} finiti sono senza anno`)}</strong><br />
        <small>{unita[0] === 'anime' && 'AnimeWorld non esporta quando li hai visti. '}Se ricordi quando li hai visti puoi indicarlo tu.</small>
      </div>
      <div className="azioni"><button onClick={() => setAperto(true)}>Indica l'anno</button></div>
    </div>
  )
  return (
    <section className="assegna">
      <h3>In che anno li hai visti?</h3>
      <div className="campi">
        <label>Visti nel
          <select value={anno} onChange={(e) => setAnno(Number(e.target.value))}>
            {Array.from({ length: ADESSO - 1979 }, (_, i) => ADESSO - i).map((a) => <option key={a}>{a}</option>)}
          </select>
        </label>
        <label>Cerca<input type="search" value={cerca} onChange={(e) => { setCerca(e.target.value); setMostra(50) }} /></label>
      </div>
      {possibili.length < voci.length && <p className="tenue">{quanti(voci.length - possibili.length, `${unita[0]} nascosto`, `${unita[1]} nascosti`)} perché usciti dopo il {anno}.</p>}
      <ul className="righe scelte">
        {trovate.slice(0, mostra).map((v) => (
          <li key={v.visione}>
            <label className="scelta">
              <input type="checkbox" checked={scelte.has(v.visione)} onChange={() => cambia(v.visione)} />
              <img src={v.copertina ?? undefined} alt="" loading="lazy" width="34" height="50" />
              <span>{v.titolo}<Romaji testo={v.romaji} titolo={v.titolo} /><small>{infoBreve(v.formato, v.uscita, null)}</small></span>
            </label>
            <button className="collegamento" onClick={() => apri(v.visione)} aria-label={`Apri la scheda di ${v.titolo}`}>Scheda</button>
          </li>
        ))}
      </ul>
      {trovate.length === 0 && <p>Nessun {unita[0]} trovato.</p>}
      {trovate.length > mostra && <button onClick={() => setMostra(mostra + 100)}>Mostra altri ({n(trovate.length - mostra)})</button>}
      <div className="azioni conferma-anno">
        <button className="primario" disabled={occupato || attive.length === 0} onClick={async () => { if (await segna(attive, anno)) setScelte(new Set()) }}>
          {attive.length ? `Segna ${n(attive.length)} come visti nel ${anno}` : `Scegli ${unita[0] === 'anime' ? 'gli anime' : 'i titoli'}`}
        </button>
        <button onClick={() => { setAperto(false); setScelte(new Set()) }}>Chiudi elenco</button>
      </div>
    </section>
  )
}
