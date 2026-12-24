import { useEffect, useRef, useState, type FormEvent } from 'react'
import { chiama, type Amico, type Visione } from './api.ts'
import { Finestra, useAzione } from './Pannelli.tsx'
import { Visibilita } from './Visibilita.tsx'

interface Persona { id: number; stato: 'no' | 'invito' | 'scaduto' | 'attivo' | 'bloccato'; invitoFino: number | null; ultimo: number | null }
interface Accessi { attivi: boolean; persone: Persona[] }

const ETICHETTE = { no: 'Senza accesso', invito: 'Invito creato', scaduto: 'Invito scaduto', attivo: 'Accesso attivo', bloccato: 'Bloccato' }
const GIORNO = 86_400_000

function ingresso(il: number | null) {
  if (!il) return ''
  const ora = new Date(il).toLocaleTimeString('it', { hour: '2-digit', minute: '2-digit' })
  const giorni = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(il).setHours(0, 0, 0, 0)) / GIORNO)
  return `Ultimo ingresso: ${giorni === 0 ? `oggi alle ${ora}` : giorni === 1 ? `ieri alle ${ora}` : new Date(il).toLocaleDateString('it', { day: 'numeric', month: 'long', year: 'numeric' })}`
}
const scade = (fino: number) => { const g = Math.ceil((fino - Date.now()) / GIORNO); return `Invito valido ancora ${g === 1 ? 'un giorno' : `${g} giorni`}` }
function dettaglio(p: Persona) {
  if (p.stato === 'bloccato') return 'Uscito da tutti i dispositivi. La sua lista resta salvata'
  if (p.stato === 'attivo') return [ingresso(p.ultimo), p.invitoFino && scade(p.invitoFino)].filter(Boolean).join(' · ')
  return p.invitoFino ? scade(p.invitoFino) : ''
}

export function Amici({ amici, visioni, chiudi, carica }: { amici: Amico[]; visioni: Visione[]; chiudi: () => void; carica: () => Promise<void> }) {
  const [nome, setNome] = useState('')
  const [daEliminare, setDaEliminare] = useState<number | null>(null)
  const [accessi, setAccessi] = useState<Accessi | null>(null)
  const [invito, setInvito] = useState<{ id: number; indirizzo: string } | null>(null)
  const [nota, setNota] = useState('')
  const leggi = async () => setAccessi(await chiama<Accessi>('GET', '/ospiti'))
  const { errore, occupato, esegui } = useAzione(async () => { await carica(); await leggi() })
  useEffect(() => { void esegui(async () => {}) }, [])
  const attivi = accessi?.attivi === true

  const aggiungi = async (e: FormEvent) => {
    e.preventDefault()
    if (nome.trim() && (await esegui(() => chiama('POST', '/amici', { nome })))) setNome('')
  }
  const rinomina = (a: Amico, nuovo: string, conAccesso: boolean) => {
    if (!nuovo.trim() || nuovo.trim() === a.nome) return
    void esegui(() => chiama('PATCH', `/amici/${a.id}`, { nome: nuovo })).then((r) => { if (r && conAccesso) setNota(`Da ora entra scrivendo "${nuovo.trim()}" come nome utente: faglielo sapere.`) })
  }
  const invita = async (a: Amico) => {
    setNota('')
    const r = await esegui(() => chiama<{ gettone: string }>('POST', `/ospiti/${a.id}/invito`))
    if (r) setInvito({ id: a.id, indirizzo: `${location.origin}/#invito=${r.gettone}` })
  }
  const blocca = async (a: Amico, bloccato: boolean) => {
    if (!await esegui(() => chiama('PUT', `/ospiti/${a.id}/blocco`, { bloccato }))) return
    setInvito(null)
    setNota(bloccato ? `${a.nome}: accesso bloccato.` : `${a.nome}: accesso sbloccato. Può rientrare con la password di prima.`)
  }
  return (
    <Finestra titolo={attivi ? 'Amici e accessi' : 'Amici'} chiudi={chiudi}>
      <form className="riga" onSubmit={aggiungi}>
        <label>Nome
          <input data-fuoco maxLength={60} value={nome} onChange={(e) => setNome(e.target.value)} />
        </label>
        <button className="primario" disabled={occupato}>Aggiungi</button>
      </form>
      {errore}
      {attivi && <p className="tenue">Un amico può restare un semplice nome, oppure avere un accesso suo.</p>}
      <p className="riuscito nota-amici" role="status">{nota}</p>
      {amici.length === 0 && <p className="tenue">Aggiungi le persone con cui guardi anime e film, poi sceglile nella scheda di ogni serie.</p>}
      <ul className={attivi ? 'righe persone' : 'righe'}>
        {amici.map((a) => {
          const insieme = visioni.filter((v) => v.amici.includes(a.id)).length
          const p = accessi?.persone.find((x) => x.id === a.id)
          const conAccesso = attivi && p !== undefined && p.stato !== 'no'
          return (
            <li key={a.id}>
              <input key={a.nome} defaultValue={a.nome} maxLength={60} aria-label={`Nome di ${a.nome}`} onBlur={(e) => rinomina(a, e.target.value, conAccesso)} />
              <small>{insieme === 1 ? '1 titolo' : `${insieme} titoli`}</small>
              {daEliminare === a.id
                ? <button className="pericolo" disabled={occupato} onClick={() => esegui(() => chiama('DELETE', `/amici/${a.id}`))}>Conferma</button>
                : <button aria-label={`Elimina ${a.nome}`} onClick={() => setDaEliminare(a.id)}>Elimina</button>}
              {daEliminare === a.id && conAccesso && <p className="errore" role="alert">Elimina anche il suo accesso, la sua lista, i voti e le note. Per chiudere solo l'accesso usa Blocca.</p>}
              {attivi && p && <div className="accesso-amico">
                <span><i className={`segno ${p.stato}`}>{ETICHETTE[p.stato]}</i><small>{dettaglio(p)}</small></span>
                <span className="azioni">
                  <button disabled={occupato} aria-label={`${p.stato === 'no' ? 'Attiva accesso' : 'Nuovo invito'} per ${a.nome}`} onClick={() => invita(a)}>{p.stato === 'no' ? 'Attiva accesso' : 'Nuovo invito'}</button>
                  {p.stato === 'attivo' && <button disabled={occupato} aria-label={`Blocca ${a.nome}`} onClick={() => blocca(a, true)}>Blocca</button>}
                  {p.stato === 'bloccato' && <button disabled={occupato} aria-label={`Sblocca ${a.nome}`} onClick={() => blocca(a, false)}>Sblocca</button>}
                </span>
              </div>}
              {invito?.id === a.id && <LinkInvito nome={a.nome} indirizzo={invito.indirizzo} />}
            </li>
          )
        })}
      </ul>
      {attivi && <Visibilita esegui={esegui} occupato={occupato} />}
    </Finestra>
  )
}

function LinkInvito({ nome, indirizzo }: { nome: string; indirizzo: string }) {
  const ref = useRef<HTMLInputElement>(null)
  const [esito, setEsito] = useState('')
  useEffect(() => { ref.current?.focus(); ref.current?.select() }, [indirizzo])
  const copia = async () => {
    // In casa, senza https, il browser non concede gli appunti moderni: resta il comando di una volta.
    const riuscito = await (navigator.clipboard?.writeText(indirizzo).then(() => true, () => false) ?? false)
    ref.current?.select()
    setEsito(riuscito || document.execCommand('copy') ? 'Copiato. Mandalo in privato.' : 'Il browser non permette di copiarlo: copia tu il testo selezionato.')
  }
  return (
    <div className="link-invito">
      <p><strong>Invito per {nome}.</strong> Vale 7 giorni e una volta sola: aprendolo, sceglie la password. Annulla gli inviti precedenti.</p>
      {location.protocol !== 'https:' && <p className="errore">Questo link funziona solo da questa rete. Per mandarlo a un amico, apri l'app dall'indirizzo https e crea l'invito da lì.</p>}
      <div><input ref={ref} readOnly value={indirizzo} aria-label={`Link di invito per ${nome}`} /><button type="button" className="primario" onClick={copia}>Copia</button></div>
      <p className="tenue" role="status">{esito || 'Mandalo in privato: chi ha il link può entrare al suo posto. Non sarà più visibile dopo la chiusura.'}</p>
    </div>
  )
}
