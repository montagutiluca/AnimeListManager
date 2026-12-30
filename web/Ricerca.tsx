import { useState, type ReactNode, type Ref } from 'react'
import { LINGUE } from './api.ts'
import { LIBERI, ORDINI, TIPI_CATALOGO, attivi, type Cercabile, type Filtri } from './filtri.ts'
import { Icona } from './Icone.tsx'
import { Finestra } from './Pannelli.tsx'

/*
 * La barra di ricerca comune: campo, filtri, etichette dei filtri attivi e risultato vuoto.
 * Sul telefono i filtri stanno in un pannello, così i titoli cominciano subito.
 */

type Cambia = (f: Partial<Filtri>) => void
const quanti = (n: number) => (n === 1 ? '1 titolo' : `${n} titoli`)

/** Campo, scelte e, sul telefono, il pannello. `scelte` null: solo il campo. `solo`: ciò che sul PC sta altrove. */
export function Barra({ testo, q, cerca, campo, scelte, solo, attivi: n, togli, mostra }: {
  testo: string; q: string; cerca: (q: string) => void; campo?: Ref<HTMLInputElement>
  scelte: ReactNode; solo?: ReactNode; attivi: number; togli: () => void; mostra: string
}) {
  const [aperti, setAperti] = useState(false)
  return (
    <div className="barra-cerca">
      <label className="ricerca">
        <span className="nascosto">{testo}</span>
        <input ref={campo} type="search" placeholder={testo} enterKeyHint="search" autoComplete="off" maxLength={100} value={q} onChange={(e) => cerca(e.target.value)}
          // Sul telefono "Cerca" chiude la tastiera e lascia vedere i risultati, già pronti.
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && matchMedia('(pointer: coarse)').matches) e.currentTarget.blur() }} />
        <Icona nome="cerca" />
        {campo && <kbd aria-hidden="true">/</kbd>}
      </label>
      {scelte && <>
        <div className="solo-pc">{scelte}</div>
        <button className="solo-tel" aria-haspopup="dialog" onClick={() => setAperti(true)}><Icona nome="impostazioni" />Filtri{n > 0 && <span className="conta" aria-label={n === 1 ? '1 attivo' : `${n} attivi`}>{n}</span>}</button>
        {aperti && (
          <Finestra titolo="Filtri e ordine" chiudi={() => setAperti(false)}>
            <div className="campi-filtri">{scelte}{solo}</div>
            <div className="azioni">
              <button disabled={!n} onClick={togli}>Togli i filtri</button>
              <button className="primario" onClick={(e) => e.currentTarget.closest('dialog')!.close()}>{mostra}</button>
            </div>
          </Finestra>
        )}
      </>}
    </div>
  )
}

/** Quanti titoli, e i filtri attivi da togliere uno per uno. */
export function Etichette({ quanti, voci, azzera, children }: { quanti: string; voci: { nome: string; togli: () => void }[]; azzera: () => void; children?: ReactNode }) {
  return (
    <div className="esito-ricerca">
      <span role="status">{quanti}</span>
      {voci.map((v) => <button key={v.nome} className="filtro-attivo" aria-label={`Togli il filtro ${v.nome}`} onClick={v.togli}>{v.nome}<Icona nome="chiudi" /></button>)}
      {voci.length > 1 && <button className="collegamento" onClick={azzera}>Togli i filtri</button>}
      {children}
    </div>
  )
}

/** `dove` null: solo il campo, come in Home. */
export function BarraRicerca({ testo, dove, titoli, filtri, filtra, trovati }: {
  testo: string; dove: keyof typeof ORDINI | null; titoli: Cercabile[]; filtri: Filtri; filtra: Cambia; trovati: number
}) {
  const quantiAttivi = attivi(dove === 'catalogo' ? { ...filtri, tipo: '' } : filtri).length
  return <Barra testo={testo} q={filtri.q} cerca={(q) => filtra({ q })} attivi={quantiAttivi} mostra={`Mostra ${quanti(trovati)}`}
    scelte={dove && <Scelte dove={dove} titoli={titoli} filtri={filtri} filtra={filtra} />} solo={dove === 'catalogo' && <SoloWeb titoli={titoli} filtri={filtri} filtra={filtra} />}
    togli={() => filtra({ ...LIBERI, q: filtri.q, ordine: filtri.ordine, tipo: dove === 'catalogo' ? filtri.tipo : '' })} />
}

/** Compaiono solo le scelte che servono a questi titoli, più quella già fatta: così si può sempre togliere. */
function Scelte({ dove, titoli, filtri, filtra }: { dove: keyof typeof ORDINI; titoli: Cercabile[]; filtri: Filtri; filtra: Cambia }) {
  const { tipo, genere, lingua, ordine } = filtri
  const generi = [...new Set([...titoli.flatMap((t) => t.generi), ...(genere ? [genere] : [])])].sort((a, b) => a.localeCompare(b, 'it'))
  const tipi = TIPI_CATALOGO.filter(([id]) => id === tipo || titoli.some((t) => t.tipo === id))
  const lingue = LINGUE.filter((l) => l.id === lingua || titoli.some((t) => t.lingue?.includes(l.id)))
  return (
    <>
      {dove === 'lista' && tipi.length > 1 && <Scelta nome="Tipo" tutti="Tutti" valore={tipo} voci={tipi} cambia={(v) => filtra({ tipo: v })} />}
      {generi.length > 0 && <Scelta nome="Genere" tutti="Tutti" valore={genere} voci={generi.map((g) => [g, g] as const)} cambia={(v) => filtra({ genere: v })} />}
      {lingue.length > 0 && <Scelta nome="Lingua" tutti="Tutte" valore={lingua} voci={lingue.map((l) => [l.id, l.nome] as const)} cambia={(v) => filtra({ lingua: v })} />}
      <Scelta nome="Ordina per" valore={ordine} voci={ORDINI[dove]} cambia={(v) => filtra({ ordine: v })} />
    </>
  )
}

export function Scelta<T extends string>({ nome, tutti, valore, voci, cambia }: { nome: string; tutti?: string; valore: T | ''; voci: readonly (readonly [T, string])[]; cambia: (v: T | '') => void }) {
  return (
    <label>{nome}
      <select data-attivo={tutti !== undefined && valore !== ''} value={valore} onChange={(e) => cambia(e.target.value as T | '')}>
        {tutti && <option value="">{tutti}</option>}
        {voci.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
      </select>
    </label>
  )
}

export function SoloWeb({ titoli, filtri, filtra }: { titoli: Cercabile[]; filtri: Filtri; filtra: Cambia }) {
  if (!filtri.soloWeb && titoli.every((t) => t.web)) return null
  return <label className="solo-web"><input type="checkbox" checked={filtri.soloWeb} onChange={(e) => filtra({ soloWeb: e.target.checked })} />Solo titoli che si aprono nel browser</label>
}

/** `tipi`: il tipo si vede già dai pulsanti. */
export function Esito({ n, filtri, filtra, tipi }: { n: number; filtri: Filtri; filtra: Cambia; tipi?: boolean }) {
  return <Etichette quanti={quanti(n)} azzera={() => filtra({ ...LIBERI, q: filtri.q, ordine: filtri.ordine })}
    voci={attivi(tipi ? { ...filtri, tipo: '' } : filtri).map(([k, nome]) => ({ nome, togli: () => filtra({ [k]: LIBERI[k] }) }))} />
}

/** Perché non c'è nulla, e come uscirne. `senza`: quanti titoli si troverebbero senza filtri. */
export function Nessuno({ filtri, filtra, senza, children }: { filtri: Filtri; filtra: Cambia; senza: number; children?: ReactNode }) {
  const q = filtri.q.trim(), con = attivi(filtri).length > 0
  return (
    <div className="vuoto riquadro-vuoto">
      <p>{q ? `Nessun titolo per “${q}”${con ? ' con questi filtri' : ''}.` : 'Nessun titolo con questi filtri.'}</p>
      {children}
      {q && con && senza > 0 ? <button onClick={() => filtra({ ...LIBERI, q: filtri.q, ordine: filtri.ordine })}>Cerca senza filtri ({senza})</button>
        : <button onClick={() => filtra({ ...LIBERI, ordine: filtri.ordine })}>{con ? 'Togli i filtri' : 'Cancella la ricerca'}</button>}
    </div>
  )
}
