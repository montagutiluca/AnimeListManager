import { useDeferredValue, useEffect, useRef, useState } from 'react'
import { chiama, data } from './api.ts'
import { Icona } from './Icone.tsx'
import { Finestra, useAzione } from './Pannelli.tsx'

type Stato = 'cartelle' | 'nomi' | 'decidere' | 'ordine'
type Posto = number | 'extra' | 'proprie' | 'fermo'
interface Serie { cartella: string; stato: Stato; file: number; totale: number; bloccati: number; cartelle: string[]; motivi: string[] }
interface Fatto { lotto: number; cartella: string; quando: number; file: number }
interface Piano {
  cartella: string; serie: string; multi: boolean; stato: Stato; motivi: string[]; nonCollegati: number; firma: string
  voci: { animeId: number; titolo: string; file: number; posto: Posto; scheda: boolean }[]
  file: { id: number; da: string; a: string; blocco: string | null; accompagna: number; accorciato: boolean }[]
}
interface Esito { lotto: number | null; fatti: number; errori: { nome: string; motivo: string }[] }
interface Scelte { serie: string; etichette: boolean; voci: Record<string, number | 'extra' | 'fermo'> }

const SCHEDE: [Stato, string, string][] = [
  ['cartelle', 'Da riordinare', 'Le stagioni vanno ognuna nella sua cartella; film, OAV e speciali in «Film e OAV».'],
  ['nomi', 'Solo nomi', 'I file sono nella cartella giusta: cambia solo qualche nome.'],
  ['decidere', 'Da decidere', 'Saghe, cartelle con un nome proprio o serie diverse insieme: guarda la proposta e correggila prima di confermare.'],
  ['ordine', 'In ordine', 'Qui non c\'è niente da fare.'],
]
const quanti = (n: number) => (n === 1 ? '1 file' : `${n} file`)
const semplice = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const nome = (p: string) => p.split(/[\\/]/).at(-1)!
const dentro = (p: string, radice: string) => p.slice(radice.length + 1).split(/[\\/]/).slice(0, -1).join(' / ')
const stagione = (n: number) => `Stagione ${String(n).padStart(2, '0')}`

/** Riordina le cartelle del NAS, una serie alla volta. */
export function Riordina({ chiudi, carica }: { chiudi: () => void; carica: () => Promise<void> }) {
  const [dati, setDati] = useState<{ serie: Serie[]; fatti: Fatto[] } | null>(null)
  const [scheda, setScheda] = useState<Stato>('cartelle')
  const [cerca, setCerca] = useState('')
  const [scelta, setScelta] = useState<string | null>(null)
  const [esito, setEsito] = useState<{ testo: string; lotto: number | null; errori: Esito['errori'] } | null>(null)
  const { errore, occupato, esegui } = useAzione(carica)
  const leggi = async () => setDati(await chiama('GET', '/riordino'))
  useEffect(() => { void esegui(leggi) }, [])

  const annulla = (lotto: number, cartella: string) => esegui(async () => {
    const r = await chiama<Esito>('POST', `/riordino/${lotto}/annulla`)
    setEsito({ testo: `${nome(cartella)}: ${r.fatti === 1 ? '1 file tornato' : `${r.fatti} file tornati`} dov'era${r.fatti === 1 ? '' : 'no'}.`, lotto: null, errori: r.errori })
    await leggi()
  })
  const finito = async (cartella: string, r: Esito) => {
    setScelta(null)
    setEsito({ testo: `${nome(cartella)}: ${r.fatti === 1 ? '1 file messo' : `${r.fatti} file messi`} in ordine.`, lotto: r.lotto, errori: r.errori })
    await leggi()
  }
  const testo = semplice(useDeferredValue(cerca).trim())
  const trovate = (dati?.serie ?? []).filter((s) => !testo || semplice(nome(s.cartella)).includes(testo))
  const visibili = trovate.filter((s) => s.stato === scheda)

  return (
    <Finestra titolo="Riordina le cartelle del NAS" chiudi={chiudi} larga>
      {scelta ? <Dettaglio key={scelta} cartella={scelta} indietro={() => setScelta(null)} fatto={(r) => finito(scelta, r)} carica={carica} /> : <>
        <p className="tenue">Con più stagioni i file diventano <strong>Stagione 02 / Serie - 2x01 - Titolo</strong>, con una sola restano <strong>Serie - 01 - Titolo</strong>. Scegli una serie per vedere che cosa cambierebbe: finché non confermi non si sposta niente.</p>
        {errore}
        {esito && (
          <div role="status" className="riuscito">
            <p>{esito.testo} {esito.lotto !== null && <button disabled={occupato} onClick={() => void annulla(esito.lotto!, dati!.fatti.find((f) => f.lotto === esito.lotto)!.cartella)}>Annulla</button>}</p>
            {esito.errori.length > 0 && <ul>{esito.errori.map((e, i) => <li key={i}><strong>{e.nome}</strong>: {e.motivo}</li>)}</ul>}
          </div>
        )}
        {!dati && occupato && <p role="status">Guardo tutte le serie…</p>}
        {dati && <>
          {dati.fatti.length > 0 && (
            <details>
              <summary>Riordini fatti ({dati.fatti.length})</summary>
              <ul className="righe">{dati.fatti.map((f) => (
                <li key={f.lotto}><span>{nome(f.cartella)}<small>{quanti(f.file)}, {data(f.quando)}</small></span>
                  <button disabled={occupato} aria-label={`Annulla il riordino di ${nome(f.cartella)}`} onClick={() => void annulla(f.lotto, f.cartella)}>Annulla</button></li>
              ))}</ul>
            </details>
          )}
          <div className="stati" role="group" aria-label="Serie">
            {SCHEDE.map(([id, n]) => <button key={id} aria-pressed={scheda === id} onClick={() => setScheda(id)}>{n} <span>{trovate.filter((s) => s.stato === id).length}</span></button>)}
          </div>
          <label>Cerca una serie<input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} /></label>
          <p className="tenue">{SCHEDE.find(([id]) => id === scheda)![2]}</p>
          {visibili.length === 0 && <p className="tenue">{testo ? 'Nessuna serie con questo nome in questo elenco.' : 'Nessuna serie in questo elenco.'}</p>}
          <ul className="righe riordino">
            {visibili.map((s) => (
              <li key={s.cartella}>
                <button disabled={occupato} onClick={() => { setEsito(null); setScelta(s.cartella) }}>
                  <span><strong>{nome(s.cartella)}</strong>
                    <small>{s.motivi[0] ?? (s.cartelle.length ? `Verso: ${s.cartelle.join(', ')}` : s.stato === 'ordine' ? quanti(s.totale) : 'Stessa cartella')}</small>
                  </span>
                  {s.file > 0 && <small>{s.file} di {s.totale}</small>}
                  <Icona nome="avanti" />
                </button>
              </li>
            ))}
          </ul>
        </>}
      </>}
    </Finestra>
  )
}

function Dettaglio({ cartella, indietro, fatto, carica }: { cartella: string; indietro: () => void; fatto: (r: Esito) => Promise<void>; carica: () => Promise<void> }) {
  const [piano, setPiano] = useState<Piano | null>(null)
  const [scelte, setScelte] = useState<Scelte>({ serie: '', etichette: true, voci: {} })
  const { errore, occupato, esegui } = useAzione(carica)
  const titolo = useRef<HTMLHeadingElement>(null)
  const leggi = (s: Scelte) => esegui(async () => { setScelte(s); setPiano(await chiama<Piano>('POST', '/riordino/anteprima', { cartella, ...s })) })
  useEffect(() => { titolo.current?.focus(); void leggi(scelte) }, [])

  const pronti = piano?.file.filter((f) => !f.blocco).length ?? 0
  const bloccati = piano?.file.filter((f) => f.blocco) ?? []
  const gruppi = new Map<string, Piano['file']>()
  for (const f of piano?.file ?? []) if (!f.blocco) { const d = dentro(f.a, cartella); gruppi.set(d, [...(gruppi.get(d) ?? []), f]) }
  const cambiaVoce = (id: number, v: string) => leggi({ ...scelte, voci: { ...scelte.voci, [id]: v === 'extra' || v === 'fermo' ? v : Number(v) } })

  return <>
    <div><button onClick={indietro} disabled={occupato}><Icona nome="indietro" />Tutte le serie</button></div>
    <h3 ref={titolo} tabIndex={-1}>{nome(cartella)}</h3>
    {errore}
    {!piano && occupato && <p role="status">Preparo l'anteprima…</p>}
    {piano && <>
      {piano.motivi.length > 0 && <div className="errore" role="note"><p>Da controllare prima di confermare:</p><ul>{piano.motivi.map((m) => <li key={m}>{m}</li>)}</ul></div>}
      <details className="scelte-riordino" open={piano.motivi.length > 0 || undefined}>
        <summary>Cambia nome o stagioni</summary>
        <form className="riga" onSubmit={(e) => { e.preventDefault(); void leggi({ ...scelte, serie: scelte.serie.trim() }) }}>
          <label>Nome della serie nei file
            <input value={scelte.serie} placeholder={piano.serie} maxLength={150} onChange={(e) => setScelte({ ...scelte, serie: e.target.value })} />
          </label>
          <button disabled={occupato}>Applica</button>
        </form>
        <label className="in-linea"><input type="checkbox" checked={scelte.etichette} disabled={occupato} onChange={(e) => void leggi({ ...scelte, etichette: e.target.checked })} />
          Mantieni lingua e qualità nel nome, per esempio [SUB ITA]
        </label>
        <ul className="righe">
          {piano.voci.map((v) => (
            <li key={v.animeId}>
              <span>{v.titolo}<small>{quanti(v.file)}</small></span>
              <select aria-label={`Dove va ${v.titolo}`} value={String(v.posto)} disabled={occupato} onChange={(e) => void cambiaVoce(v.animeId, e.target.value)}>
                {v.posto === 'proprie' && <option value="proprie">Le sue stagioni</option>}
                {!v.scheda && Array.from({ length: Math.max(12, typeof v.posto === 'number' ? v.posto : 0) }, (_, i) => <option key={i} value={i + 1}>{stagione(i + 1)}</option>)}
                <option value="extra">Film e OAV</option>
                <option value="fermo">Lascia dov'è</option>
              </select>
            </li>
          ))}
        </ul>
        {!piano.multi && <p className="tenue">Con una stagione sola gli episodi restano nella cartella della serie.</p>}
      </details>
      {bloccati.length > 0 && (
        <details open>
          <summary className="errore">{bloccati.length === 1 ? '1 file resta dov\'è' : `${bloccati.length} file restano dove sono`}</summary>
          <ul className="righe nomi-nuovi">{bloccati.map((f) => <li key={f.id}><span>{nome(f.da)}<small className="errore">{f.blocco}</small></span></li>)}</ul>
        </details>
      )}
      {piano.nonCollegati > 0 && <p className="tenue">{piano.nonCollegati === 1 ? '1 video non collegato a nessun anime resta dov\'è.' : `${piano.nonCollegati} video non collegati a nessun anime restano dove sono.`}</p>}
      {[...gruppi].sort(([a], [b]) => a.localeCompare(b)).map(([dove, file], i) => (
        <details key={dove} open={i === 0}>
          <summary><strong>{dove || 'Cartella della serie'}</strong> <span className="tenue">{quanti(file.length)}</span></summary>
          <ul className="righe nomi-nuovi" aria-label={`Nomi nuovi in ${dove || 'cartella della serie'}`}>
            {file.map((f) => (
              <li key={f.id}><span>{nome(f.a)}<small>ora: {f.da.slice(cartella.length + 1)}</small>
                {f.accorciato && <small>Titolo accorciato: per intero il percorso sarebbe troppo lungo per Windows</small>}
                {f.accompagna > 0 && <small>{f.accompagna === 1 ? 'Con il suo file di sottotitoli o di accompagnamento' : `Con ${f.accompagna} file di accompagnamento`}</small>}</span></li>
            ))}
          </ul>
        </details>
      ))}
      {!piano.file.length && <p>Questa serie è già in ordine.</p>}
      {pronti > 0 && (
        <div className="conferma">
          <button className="primario" disabled={occupato} onClick={() => void esegui(async () => fatto(await chiama<Esito>('POST', '/riordino', { cartella, ...scelte, firma: piano.firma })))}>
            {occupato ? 'Un momento…' : `Riordina ${quanti(pronti)}`}
          </button>
          <span className="tenue">Collegamenti ed episodi visti restano gli stessi. Si può annullare.</span>
        </div>
      )}
    </>}
  </>
}
