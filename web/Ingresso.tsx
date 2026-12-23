import { useEffect, useState, type FormEvent } from 'react'
import { App } from './App.tsx'
import { chiama } from './api.ts'

export interface StatoAccesso { attivo: boolean; impostata: boolean; dentro: boolean }

/** Mostra l'app, oppure la richiesta della password quando è raggiungibile da altri dispositivi. */
export function Ingresso() {
  const [stato, setStato] = useState<StatoAccesso | null>(null)
  const [errore, setErrore] = useState('')
  const leggi = () => chiama<StatoAccesso>('GET', '/accesso').then((s) => { setStato(s); setErrore('') }, (e) => setErrore((e as Error).message))
  useEffect(() => {
    void leggi()
    // Sessione scaduta o chiusa da un altro dispositivo.
    addEventListener('accesso', leggi)
    return () => removeEventListener('accesso', leggi)
  }, [])
  if (stato?.dentro) return <App />
  if (stato) return <Porta nuova={!stato.impostata} fatto={leggi} />
  return errore ? <main className="porta"><p className="errore" role="alert">{errore}</p><button onClick={leggi}>Riprova</button></main> : null
}

function Porta({ nuova, fatto }: { nuova: boolean; fatto: () => Promise<void> }) {
  const [errore, setErrore] = useState('')
  const [occupato, setOccupato] = useState(false)
  const [mostra, setMostra] = useState(false)
  const invia = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const d = new FormData(e.currentTarget)
    setOccupato(true)
    setErrore('')
    try {
      await chiama('POST', '/accesso', { password: d.get('password'), ...(nuova && { codice: d.get('codice') }) })
      await fatto()
    } catch (x) {
      setErrore((x as Error).message)
      setOccupato(false)
    }
  }
  return (
    <main className="porta">
      <img src="/icona.svg" alt="" width="96" height="96" />
      <h1>Anime List Manager</h1>
      {nuova && <p>Crea la password per usare l'app da altri dispositivi. Scegline una lunga, che non usi altrove.</p>}
      <form onSubmit={invia}>
        {nuova && <label>Codice di attivazione
          <input name="codice" autoComplete="off" spellCheck={false} autoCapitalize="none" required aria-describedby="aiuto-codice" autoFocus />
          <small id="aiuto-codice">È nei log del contenitore, dopo "Primo accesso".</small>
        </label>}
        <input type="text" name="utente" autoComplete="username" value="anime-list-manager" readOnly hidden />
        <label>Password{nuova && ' (almeno 10 caratteri)'}
          <input name="password" type={mostra ? 'text' : 'password'} autoComplete={nuova ? 'new-password' : 'current-password'} required
            minLength={nuova ? 10 : undefined} maxLength={200} autoFocus={!nuova} aria-invalid={errore !== ''} aria-describedby={errore ? 'errore-accesso' : undefined} />
        </label>
        <label className="in-linea"><input type="checkbox" checked={mostra} onChange={(e) => setMostra(e.target.checked)} />Mostra la password</label>
        {errore && <p className="errore" id="errore-accesso" role="alert">{errore}</p>}
        <button className="primario" disabled={occupato}>{nuova ? 'Crea ed entra' : 'Entra'}</button>
      </form>
    </main>
  )
}
