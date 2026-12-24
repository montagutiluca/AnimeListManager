import { Suspense, lazy, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { App } from './App.tsx'
import { chiama } from './api.ts'
import { Icona } from './Icone.tsx'

// Una pagina rimasta aperta durante un aggiornamento non trova più questa parte: ricaricandola arriva la nuova.
const AppOspite = lazy(() => import('./Ospite.tsx').then((m) => ({ default: m.AppOspite }), () => { location.reload(); return new Promise<never>(() => {}) }))

export interface StatoAccesso { attivo: boolean; impostata: boolean; dentro: boolean; ruolo: 'admin' | 'ospite' | null; ospiti: boolean }
type Tipo = 'admin' | 'ospite'

const ULTIMO = 'ultimo-accesso'
const leggiHash = () => location.hash.slice(1)
/** La scelta e l'invito stanno dopo "#": Indietro funziona e il segreto non arriva mai nei registri del server. */
const pulisciHash = () => { history.replaceState(null, '', location.pathname + location.search); dispatchEvent(new Event('hashchange')) }

/** Mostra l'app giusta per chi è entrato, oppure la richiesta della password. */
export function Ingresso() {
  const [stato, setStato] = useState<StatoAccesso | null>(null)
  const [errore, setErrore] = useState('')
  const [hash, setHash] = useState(leggiHash)
  const leggi = () => chiama<StatoAccesso>('GET', '/accesso').then((s) => { setStato(s); setErrore('') }, (e) => setErrore((e as Error).message))
  useEffect(() => {
    void leggi()
    const cambia = () => setHash(leggiHash())
    // Sessione scaduta o chiusa da un altro dispositivo.
    addEventListener('accesso', leggi)
    addEventListener('hashchange', cambia)
    return () => { removeEventListener('accesso', leggi); removeEventListener('hashchange', cambia) }
  }, [])
  if (!stato) return errore ? <main className="porta"><p className="errore" role="alert">{errore}</p><button onClick={leggi}>Riprova</button></main> : null

  const invito = stato.ospiti && /^invito=([\w-]+)$/.exec(hash)?.[1]
  if (invito) return <Invito key={invito} gettone={invito} dentro={stato.ruolo} fatto={async () => { localStorage.setItem(ULTIMO, 'ospite'); await leggi(); pulisciHash() }} />
  // L'amministratore può guardare l'app come la vede un ospite.
  const anteprima = stato.ospiti && stato.ruolo === 'admin' && new URLSearchParams(location.search).get('come') === 'ospite'
  if (stato.dentro) return stato.ruolo === 'ospite' || anteprima ? <Suspense fallback={null}><AppOspite anteprima={anteprima} /></Suspense> : <App />
  if (!stato.impostata) return <Password nuova fatto={leggi} />
  if (!stato.ospiti) return <Password fatto={leggi} />
  if (hash !== 'admin' && hash !== 'ospite') return <Scelta />
  const fatto = async () => { localStorage.setItem(ULTIMO, hash); await leggi(); pulisciHash() }
  return hash === 'ospite' ? <EntraOspite fatto={fatto} /> : <Password scelta fatto={fatto} />
}

const Faccia = () => <img src="/icona.svg" alt="" width="96" height="96" />
const Indietro = () => <button className="indietro" onClick={pulisciHash}><Icona nome="freccia" />Cambia tipo di accesso</button>

function Scelta() {
  const ultimo = localStorage.getItem(ULTIMO)
  const voce = (tipo: Tipo, icona: 'amici' | 'scudo', nome: string, testo: string) => (
    <button className={ultimo === tipo ? 'ultimo' : ''} onClick={() => { location.hash = tipo }}>
      <Icona nome={icona} /><span><strong>{nome}</strong><small>{testo}</small></span><i className="va"><Icona nome="freccia" /></i>
    </button>
  )
  return (
    <main className="porta">
      <Faccia />
      <h1>Anime List Manager</h1>
      <p className="centro">Chi sta entrando?</p>
      <div className="ruoli">
        {voce('ospite', 'amici', 'Ospite', 'Sei tra gli amici: entra con nome e password')}
        {voce('admin', 'scudo', 'Amministratore', 'Gestisci la lista e il NAS: serve solo la password')}
      </div>
    </main>
  )
}

/** Un modulo con la password: errore accanto al campo giusto, che riprende il fuoco senza svuotare gli altri. */
function Modulo({ invia, controlla, nuova, pulsante, prima, dopo }: {
  invia: (d: FormData) => Promise<void>; controlla?: (d: FormData) => { campo: string; testo: string } | null
  nuova?: boolean; pulsante: string; prima?: (errore: { campo: string; testo: string } | null) => ReactNode; dopo?: ReactNode
}) {
  const ref = useRef<HTMLFormElement>(null)
  const [errore, setErrore] = useState<{ campo: string; testo: string } | null>(null)
  const [occupato, setOccupato] = useState(false)
  const [mostra, setMostra] = useState(false)
  // Dopo il ridisegno: da disabilitato il campo non prenderebbe il fuoco.
  useEffect(() => { if (errore) ref.current?.querySelector<HTMLElement>(`[name="${errore.campo}"]`)?.focus() }, [errore])
  const manda = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (occupato) return
    const d = new FormData(e.currentTarget)
    const password = String(d.get('password'))
    const no = controlla?.(d) ?? (!password ? { campo: 'password', testo: 'Scrivi la password' } : nuova && password.length < 10 ? { campo: 'password', testo: 'La password deve avere almeno 10 caratteri' } : null)
    setErrore(no)
    if (no) return
    setOccupato(true)
    try {
      await invia(d)
    } catch (x) {
      setErrore({ campo: 'password', testo: (x as Error).message })
    }
    setOccupato(false)
  }
  return (
    <form ref={ref} onSubmit={manda} noValidate aria-busy={occupato}>
      {prima?.(errore)}
      <label>Password{nuova && ' (almeno 10 caratteri)'}
        <input name="password" type={mostra ? 'text' : 'password'} autoComplete={nuova ? 'new-password' : 'current-password'} maxLength={200} spellCheck={false} autoCapitalize="none"
          autoFocus={!prima} aria-invalid={errore?.campo === 'password'} aria-describedby={errore?.campo === 'password' ? 'errore-accesso' : undefined} />
      </label>
      <label className="in-linea"><input type="checkbox" checked={mostra} onChange={(e) => setMostra(e.target.checked)} />Mostra la password</label>
      {errore?.campo === 'password' && <p className="errore" id="errore-accesso" role="alert">{errore.testo}</p>}
      <button className="primario" disabled={occupato}>{occupato ? 'Un momento…' : pulsante}</button>
      {dopo}
    </form>
  )
}

/** Password dell'amministratore, o sua creazione al primo avvio. */
function Password({ nuova, scelta, fatto }: { nuova?: boolean; scelta?: boolean; fatto: () => Promise<void> }) {
  return (
    <main className="porta">
      {scelta && <Indietro />}
      <Faccia />
      <h1>{scelta ? 'Entra come amministratore' : 'Anime List Manager'}</h1>
      {nuova && <p>Crea la password per usare l'app da altri dispositivi. Scegline una lunga, che non usi altrove.</p>}
      <Modulo nuova={nuova} pulsante={nuova ? 'Crea ed entra' : 'Entra'}
        invia={async (d) => { await chiama('POST', '/accesso', { password: d.get('password'), ...(nuova && { codice: d.get('codice') }) }); await fatto() }}
        controlla={(d) => nuova && !String(d.get('codice')).trim() ? { campo: 'codice', testo: 'Scrivi il codice di attivazione' } : null}
        prima={nuova ? (errore) => <>
          <label>Codice di attivazione
            <input name="codice" autoComplete="off" spellCheck={false} autoCapitalize="none" autoFocus aria-invalid={errore?.campo === 'codice'} aria-describedby={errore?.campo === 'codice' ? 'errore-codice aiuto-codice' : 'aiuto-codice'} />
            <small id="aiuto-codice">È nei log del contenitore, dopo "Primo accesso".</small>
          </label>
          {errore?.campo === 'codice' && <p className="errore" id="errore-codice" role="alert">{errore.testo}</p>}
          <NomeNascosto />
        </> : undefined}
        dopo={nuova ? undefined : <NomeNascosto />} />
    </main>
  )
}
/** Fa salvare al gestore delle password questa password separata da quelle degli ospiti. */
const NomeNascosto = ({ nome = 'anime-list-manager' }: { nome?: string }) => <input type="text" name="utente" autoComplete="username" value={nome} readOnly hidden />

function EntraOspite({ fatto }: { fatto: () => Promise<void> }) {
  return (
    <main className="porta">
      <Indietro />
      <Faccia />
      <h1>Entra come ospite</h1>
      <Modulo pulsante="Entra"
        invia={async (d) => { await chiama('POST', '/accesso/ospite', { nome: d.get('nome'), password: d.get('password') }); await fatto() }}
        controlla={(d) => String(d.get('nome')).trim() ? null : { campo: 'nome', testo: 'Scrivi il tuo nome utente' }}
        prima={(errore) => <>
          <label>Nome utente
            <input name="nome" autoComplete="username" autoCapitalize="words" spellCheck={false} maxLength={60} autoFocus aria-invalid={errore?.campo === 'nome'} aria-describedby={errore?.campo === 'nome' ? 'errore-nome' : undefined} />
          </label>
          {errore?.campo === 'nome' && <p className="errore" id="errore-nome" role="alert">{errore.testo}</p>}
        </>}
        dopo={<small>Hai dimenticato la password? Chiedi un nuovo invito a chi gestisce la lista.</small>} />
    </main>
  )
}

function Invito({ gettone, dentro, fatto }: { gettone: string; dentro: StatoAccesso['ruolo']; fatto: () => Promise<void> }) {
  const [nome, setNome] = useState('')
  const [errore, setErrore] = useState('')
  useEffect(() => { chiama<{ nome: string }>('POST', '/accesso/invito', { gettone }).then((r) => setNome(r.nome), (e) => setErrore((e as Error).message)) }, [])
  if (errore) return <main className="porta"><Faccia /><h1>Invito non valido</h1><p className="centro" role="alert">{errore}.</p><button onClick={pulisciHash}>{dentro ? 'Torna all\'app' : 'Vai all\'accesso'}</button></main>
  if (!nome) return null
  return (
    <main className="porta">
      <Faccia />
      <h1>Ciao {nome}!</h1>
      <p className="centro">Scegli la tua password. Il tuo nome utente è <strong>{nome}</strong>. Nemmeno chi ti ha invitato vedrà la password.</p>
      {dentro && <p className="nota-invito">Su questo dispositivo è già aperto un accesso{dentro === 'admin' && ' da amministratore'}. Creando la password qui, si chiude. <button onClick={pulisciHash}>Torna all'app</button></p>}
      <Modulo nuova pulsante="Crea ed entra" dopo={<NomeNascosto nome={nome} />}
        invia={async (d) => { await chiama('POST', '/accesso/invito/usa', { gettone, password: d.get('password') }); await fatto() }} />
    </main>
  )
}
